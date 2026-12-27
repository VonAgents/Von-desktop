using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

namespace VonBootstrapper
{
    internal static class Program
    {
        [DllImport("user32.dll")]
        private static extern bool SetProcessDPIAware();

        [STAThread]
        private static int Main(string[] args)
        {
            ConfigureTls();
            InstallOptions options = InstallOptions.Parse(args);
            if (options.Silent)
            {
                return RunSilent(options);
            }

            try
            {
                SetProcessDPIAware();
            }
            catch
            {
            }

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            using (SetupForm form = new SetupForm(options))
            {
                Application.Run(form);
                return form.ExitCode;
            }
        }

        private static void ConfigureTls()
        {
            // Force TLS 1.2 (and enable TLS 1.3 where the OS/.NET version supports it).
            ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072;
            try
            {
                ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072 | (SecurityProtocolType)12288;
            }
            catch
            {
            }
            ServicePointManager.DefaultConnectionLimit = 8;
        }

        private static int RunSilent(InstallOptions options)
        {
            string logPath = Path.Combine(Path.GetTempPath(), "VonSetup.log");
            InstallerEngine engine = new InstallerEngine(options, delegate(InstallProgress p)
            {
                try
                {
                    File.AppendAllText(logPath, DateTime.UtcNow.ToString("o") + " " + p.StepLabel + " " + p.Detail + Environment.NewLine);
                }
                catch
                {
                }
            });

            try
            {
                engine.Run();
                return 0;
            }
            catch (Exception ex)
            {
                try
                {
                    File.AppendAllText(logPath, DateTime.UtcNow.ToString("o") + " ERROR: " + ex.Message + Environment.NewLine);
                }
                catch
                {
                }
                return 1;
            }
        }
    }

    internal sealed class InstallOptions
    {
        public bool Silent;
        public bool NoLaunch;
        public string Repository = SetupConfig.Repository;
        public string Arch = SetupConfig.Arch;

        public static InstallOptions Parse(string[] args)
        {
            InstallOptions options = new InstallOptions();
            if (args == null)
            {
                return options;
            }

            for (int i = 0; i < args.Length; i++)
            {
                string arg = args[i] ?? string.Empty;
                if (string.Equals(arg, "/S", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(arg, "--silent", StringComparison.OrdinalIgnoreCase))
                {
                    options.Silent = true;
                }
                else if (string.Equals(arg, "--no-launch", StringComparison.OrdinalIgnoreCase))
                {
                    options.NoLaunch = true;
                }
                else if (string.Equals(arg, "--repo", StringComparison.OrdinalIgnoreCase) && i + 1 < args.Length)
                {
                    options.Repository = args[++i].Trim();
                }
                else if (string.Equals(arg, "--arch", StringComparison.OrdinalIgnoreCase) && i + 1 < args.Length)
                {
                    options.Arch = args[++i].Trim().ToLowerInvariant();
                }
            }
            return options;
        }
    }

    internal sealed class InstallProgress
    {
        public int StepIndex;
        public int StepCount;
        public string StepLabel;
        public string Detail;
        public double OverallPercent;
        public bool IsComplete;
    }

    internal sealed class ReleaseAssetInfo
    {
        public string Version;
        public string FileName;
        public string Sha512Base64;
        public long ExpectedSize;
        public string Url;
    }

    internal sealed class OpenCodeAssetInfo
    {
        public string Version;
        public string AssetName;
        public string Url;
        public string ExpectedSha256Hex;
    }

    internal sealed class InstallerEngine
    {
        private const int MaxRedirects = 8;
        private const int DownloadBufferSize = 131072;
        private const string UserAgent = "Von-Setup/1.0";

        private static readonly Regex SafeVersionRegex = new Regex(@"^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$", RegexOptions.Compiled);
        private static readonly Regex Sha256HexRegex = new Regex(@"^[0-9a-fA-F]{64}$", RegexOptions.Compiled);
        private static readonly Regex TagNameRegex = new Regex("\"tag_name\"\\s*:\\s*\"v?([^\"\\\\]+)\"", RegexOptions.Compiled);

        private readonly InstallOptions _options;
        private readonly Action<InstallProgress> _report;
        private volatile bool _cancelled;

        public InstallerEngine(InstallOptions options, Action<InstallProgress> report)
        {
            _options = options;
            _report = report;
        }

        public void Cancel()
        {
            _cancelled = true;
        }

        private void ThrowIfCancelled()
        {
            if (_cancelled)
            {
                throw new OperationCanceledException("Installation cancelled.");
            }
        }

        private void Report(int stepIndex, string stepLabel, string detail, double overallPercent)
        {
            InstallProgress p = new InstallProgress();
            p.StepIndex = stepIndex;
            p.StepCount = 3;
            p.StepLabel = stepLabel;
            p.Detail = detail;
            p.OverallPercent = Math.Max(0, Math.Min(100, overallPercent));
            _report(p);
        }

        public void Run()
        {
            string tempRoot = Path.Combine(Path.GetTempPath(), "VonSetup");
            Directory.CreateDirectory(tempRoot);

            try
            {
                // Step 1/3: Download, verify, and install Von desktop app.
                Report(1, "Installing Von", "Checking latest release...", 2);
                ReleaseAssetInfo appAsset = FetchLatestAppAsset();
                ThrowIfCancelled();
                if (string.Equals(appAsset.FileName, Path.GetFileName(Process.GetCurrentProcess().MainModule.FileName), StringComparison.OrdinalIgnoreCase))
                {
                    throw new InvalidOperationException("Release manifest (latest.yml) points to the web bootstrapper itself instead of the full installer.");
                }

                string installerPath = Path.Combine(tempRoot, appAsset.FileName);
                try
                {
                    DownloadWithResume(
                        appAsset.Url,
                        installerPath,
                        appAsset.ExpectedSize,
                        delegate(long received, long total)
                        {
                            double frac = total > 0 ? Math.Min(1.0, (double)received / total) : 0.0;
                            string detail = total > 0
                                ? string.Format("Downloading Von {0} ({1} / {2})", appAsset.Version, FormatBytes(received), FormatBytes(total))
                                : string.Format("Downloading Von {0} ({1})", appAsset.Version, FormatBytes(received));
                            Report(1, "Installing Von", detail, 3 + frac * 22);
                        });

                    ThrowIfCancelled();
                    Report(1, "Installing Von", "Verifying installer integrity...", 26);
                    VerifySha512Base64(installerPath, appAsset.Sha512Base64);

                    ThrowIfCancelled();
                    Report(1, "Installing Von", "Installing desktop app...", 28);
                    RunSilentAppInstaller(installerPath);
                }
                finally
                {
                    SafeDelete(installerPath);
                }

                string appDir = FindInstalledAppDirectory();
                if (string.IsNullOrEmpty(appDir) || !Directory.Exists(appDir))
                {
                    throw new InvalidOperationException("Von installed, but its installation folder could not be located.");
                }

                string resourcesDir = Path.Combine(appDir, "resources");
                EnsureDirectoryWritable(resourcesDir);

                // Step 2/3: Download, verify, and install OpenCode CLI (required).
                ThrowIfCancelled();
                InstallRequiredOpenCode(resourcesDir, tempRoot);

                // Step 3/3: Download and verify Parakeet Unified English 0.6B (required).
                ThrowIfCancelled();
                InstallRequiredParakeet(resourcesDir);

                ThrowIfCancelled();
                if (!_options.NoLaunch)
                {
                    LaunchInstalledApp(appDir);
                }

                InstallProgress done = new InstallProgress();
                done.StepIndex = 3;
                done.StepCount = 3;
                done.StepLabel = "Ready";
                done.Detail = "Von, OpenCode, and Parakeet are installed.";
                done.OverallPercent = 100;
                done.IsComplete = true;
                _report(done);
            }
            finally
            {
                SafeDeleteDirectory(tempRoot);
            }
        }

        private ReleaseAssetInfo FetchLatestAppAsset()
        {
            if (string.IsNullOrEmpty(_options.Repository) || !Regex.IsMatch(_options.Repository, @"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$"))
            {
                throw new InvalidOperationException("Invalid release repository.");
            }

            string manifestUrl = string.Format("https://github.com/{0}/releases/latest/download/latest.yml", _options.Repository);
            string manifestText = DownloadText(manifestUrl);
            return ParseLatestYml(manifestText, _options.Repository, _options.Arch);
        }

        private static ReleaseAssetInfo ParseLatestYml(string yaml, string repo, string arch)
        {
            string version = ReadYamlScalar(yaml, "version");
            string defaultPath = ReadYamlScalar(yaml, "path");
            string defaultSha512 = ReadYamlScalar(yaml, "sha512");

            string chosenPath = defaultPath;
            string chosenSha512 = defaultSha512;
            long chosenSize = 0;

            string archToken = string.Equals(arch, "arm64", StringComparison.OrdinalIgnoreCase) ? "arm64" : "x64";
            string[] lines = yaml.Split(new[] { "\r\n", "\n" }, StringSplitOptions.None);
            string curUrl = null;
            string curSha = null;
            long curSize = 0;
            bool inFiles = false;

            for (int i = 0; i <= lines.Length; i++)
            {
                string raw = i < lines.Length ? lines[i] : string.Empty;
                string trimmed = raw.Trim();
                bool isNewSection = i == lines.Length || (inFiles && raw.Length > 0 && !char.IsWhiteSpace(raw[0]));
                bool isNewItem = inFiles && trimmed.StartsWith("- ");

                if ((isNewSection || isNewItem) && !string.IsNullOrEmpty(curUrl))
                {
                    bool matchesArch = curUrl.IndexOf("-" + archToken + ".", StringComparison.OrdinalIgnoreCase) >= 0;
                    if (matchesArch && !string.IsNullOrEmpty(curSha))
                    {
                        chosenPath = curUrl;
                        chosenSha512 = curSha;
                        chosenSize = curSize;
                    }
                    else if (chosenSize == 0 && string.Equals(curUrl, defaultPath, StringComparison.OrdinalIgnoreCase))
                    {
                        chosenSize = curSize;
                    }
                    curUrl = null;
                    curSha = null;
                    curSize = 0;
                }

                if (i == lines.Length)
                {
                    break;
                }
                if (trimmed == "files:")
                {
                    inFiles = true;
                    continue;
                }
                if (isNewSection)
                {
                    inFiles = false;
                }
                if (!inFiles)
                {
                    continue;
                }

                string itemLine = trimmed.StartsWith("- ") ? trimmed.Substring(2).Trim() : trimmed;
                if (itemLine.StartsWith("url:"))
                {
                    curUrl = UnquoteYaml(itemLine.Substring(4));
                }
                else if (itemLine.StartsWith("sha512:"))
                {
                    curSha = UnquoteYaml(itemLine.Substring(7));
                }
                else if (itemLine.StartsWith("size:"))
                {
                    long parsed;
                    if (long.TryParse(UnquoteYaml(itemLine.Substring(5)), out parsed) && parsed > 0)
                    {
                        curSize = parsed;
                    }
                }
            }

            if (string.IsNullOrEmpty(chosenPath) || string.IsNullOrEmpty(chosenSha512))
            {
                throw new InvalidOperationException("Release manifest (latest.yml) is missing installer metadata.");
            }
            if (!IsSafeFileName(chosenPath))
            {
                throw new InvalidOperationException("Release manifest contains an unsafe installer filename.");
            }

            ReleaseAssetInfo info = new ReleaseAssetInfo();
            info.Version = string.IsNullOrEmpty(version) ? "latest" : version;
            info.FileName = chosenPath;
            info.Sha512Base64 = chosenSha512;
            info.ExpectedSize = chosenSize;
            info.Url = string.Format("https://github.com/{0}/releases/latest/download/{1}", repo, Uri.EscapeDataString(chosenPath));
            return info;
        }

        private static string ReadYamlScalar(string yaml, string key)
        {
            string prefix = key + ":";
            string[] lines = yaml.Split(new[] { "\r\n", "\n" }, StringSplitOptions.None);
            foreach (string line in lines)
            {
                if (line.StartsWith(prefix, StringComparison.Ordinal))
                {
                    return UnquoteYaml(line.Substring(prefix.Length));
                }
            }
            return null;
        }

        private static string UnquoteYaml(string raw)
        {
            string value = (raw ?? string.Empty).Trim();
            if (value.Length >= 2 &&
                ((value[0] == '\'' && value[value.Length - 1] == '\'') ||
                 (value[0] == '"' && value[value.Length - 1] == '"')))
            {
                return value.Substring(1, value.Length - 2);
            }
            return value;
        }

        private void RunSilentAppInstaller(string installerPath)
        {
            ProcessStartInfo psi = new ProcessStartInfo();
            psi.FileName = installerPath;
            psi.Arguments = "/S";
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;

            using (Process process = Process.Start(psi))
            {
                if (process == null)
                {
                    throw new InvalidOperationException("Could not start the Von installer.");
                }
                while (!process.WaitForExit(250))
                {
                    ThrowIfCancelled();
                }
                if (process.ExitCode != 0)
                {
                    throw new InvalidOperationException(string.Format("Von installer exited with code {0}.", process.ExitCode));
                }
            }
        }

        private void InstallRequiredOpenCode(string resourcesDir, string tempRoot)
        {
            Report(2, "Installing OpenCode", "Checking latest OpenCode release...", 36);
            OpenCodeAssetInfo asset = FetchLatestOpenCodeAsset();
            ThrowIfCancelled();

            string targetDir = Path.Combine(resourcesDir, "opencode");
            string targetExe = Path.Combine(targetDir, "opencode.exe");
            string shaSidecar = targetExe + ".sha256";
            string archiveMarker = Path.Combine(targetDir, ".archive-sha256");

            if (File.Exists(targetExe) && File.Exists(shaSidecar) && File.Exists(archiveMarker))
            {
                try
                {
                    string savedArchiveSha = File.ReadAllText(archiveMarker).Trim().ToLowerInvariant();
                    string sidecarToken = File.ReadAllText(shaSidecar).Trim().Split(new[] { ' ', '\t', '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries)[0];
                    if (savedArchiveSha == asset.ExpectedSha256Hex &&
                        Sha256HexRegex.IsMatch(sidecarToken) &&
                        string.Equals(ComputeSha256Hex(targetExe), sidecarToken, StringComparison.OrdinalIgnoreCase))
                    {
                        Report(2, "Installing OpenCode", string.Format("OpenCode {0} is already installed.", asset.Version), 50);
                        return;
                    }
                }
                catch
                {
                }
            }

            string zipPath = Path.Combine(tempRoot, asset.AssetName);
            string extractDir = Path.Combine(tempRoot, "opencode-extract");
            try
            {
                DownloadWithResume(
                    asset.Url,
                    zipPath,
                    0,
                    delegate(long received, long total)
                    {
                        double frac = total > 0 ? Math.Min(1.0, (double)received / total) : 0.0;
                        string detail = total > 0
                            ? string.Format("Downloading OpenCode {0} ({1} / {2})", asset.Version, FormatBytes(received), FormatBytes(total))
                            : string.Format("Downloading OpenCode {0} ({1})", asset.Version, FormatBytes(received));
                        Report(2, "Installing OpenCode", detail, 37 + frac * 11);
                    });

                ThrowIfCancelled();
                Report(2, "Installing OpenCode", "Verifying OpenCode checksum...", 48);
                string actualZipSha = ComputeSha256Hex(zipPath);
                if (!string.Equals(actualZipSha, asset.ExpectedSha256Hex, StringComparison.OrdinalIgnoreCase))
                {
                    throw new InvalidOperationException("OpenCode download failed SHA-256 verification.");
                }

                Report(2, "Installing OpenCode", "Extracting OpenCode...", 49);
                SafeDeleteDirectory(extractDir);
                Directory.CreateDirectory(extractDir);
                string extractedExe = ExtractSafeZipAndFindExe(zipPath, extractDir, "opencode.exe");
                if (string.IsNullOrEmpty(extractedExe))
                {
                    throw new InvalidOperationException("OpenCode archive did not contain opencode.exe.");
                }

                Directory.CreateDirectory(targetDir);
                string stagedExe = Path.Combine(targetDir, "opencode.exe.new");
                File.Copy(extractedExe, stagedExe, true);
                string exeSha = ComputeSha256Hex(stagedExe);
                AtomicReplace(stagedExe, targetExe);
                File.WriteAllText(shaSidecar, exeSha + "  opencode.exe\n", new UTF8Encoding(false));
                File.WriteAllText(archiveMarker, asset.ExpectedSha256Hex + "\n", new UTF8Encoding(false));

                Report(2, "Installing OpenCode", string.Format("OpenCode {0} installed.", asset.Version), 50);
            }
            finally
            {
                SafeDelete(zipPath);
                SafeDeleteDirectory(extractDir);
            }
        }

        private OpenCodeAssetInfo FetchLatestOpenCodeAsset()
        {
            string latestJson = DownloadText("https://api.github.com/repos/anomalyco/opencode/releases/latest");
            Match match = TagNameRegex.Match(latestJson);
            if (!match.Success)
            {
                throw new InvalidOperationException("Could not determine the latest OpenCode release version.");
            }
            string version = match.Groups[1].Value.Trim();
            if (!SafeVersionRegex.IsMatch(version))
            {
                throw new InvalidOperationException("OpenCode release returned an invalid version tag.");
            }

            string target = string.Equals(_options.Arch, "arm64", StringComparison.OrdinalIgnoreCase)
                ? "windows-arm64"
                : "windows-x64";
            string assetName = string.Format("opencode-{0}.zip", target);
            string baseUrl = string.Format("https://github.com/anomalyco/opencode/releases/download/v{0}", version);
            string checksumsText = DownloadText(baseUrl + "/SHA256SUMS");
            string expectedSha = ParseChecksumsFile(checksumsText, assetName);
            if (string.IsNullOrEmpty(expectedSha))
            {
                throw new InvalidOperationException(string.Format("OpenCode SHA256SUMS is missing an entry for {0}.", assetName));
            }

            OpenCodeAssetInfo info = new OpenCodeAssetInfo();
            info.Version = version;
            info.AssetName = assetName;
            info.Url = baseUrl + "/" + assetName;
            info.ExpectedSha256Hex = expectedSha;
            return info;
        }

        private static string ParseChecksumsFile(string text, string assetName)
        {
            string[] lines = (text ?? string.Empty).Split(new[] { "\r\n", "\n" }, StringSplitOptions.RemoveEmptyEntries);
            foreach (string rawLine in lines)
            {
                string line = rawLine.Trim();
                int sep = line.IndexOfAny(new[] { ' ', '\t' });
                if (sep <= 0)
                {
                    continue;
                }
                string hash = line.Substring(0, sep).Trim();
                string name = line.Substring(sep).Trim().TrimStart('*');
                if (name.StartsWith("./", StringComparison.Ordinal))
                {
                    name = name.Substring(2);
                }
                if (string.Equals(name, assetName, StringComparison.OrdinalIgnoreCase) && Sha256HexRegex.IsMatch(hash))
                {
                    return hash.ToLowerInvariant();
                }
            }
            return null;
        }

        private void InstallRequiredParakeet(string resourcesDir)
        {
            string targetDir = Path.Combine(resourcesDir, "speech-models");
            Directory.CreateDirectory(targetDir);
            string targetPath = Path.Combine(targetDir, SetupConfig.ParakeetFilename);
            string partPath = targetPath + ".part";

            if (File.Exists(targetPath))
            {
                Report(3, "Installing Parakeet voice model", "Verifying existing Parakeet model...", 52);
                FileInfo existing = new FileInfo(targetPath);
                if (existing.Length == SetupConfig.ParakeetSizeBytes &&
                    string.Equals(ComputeSha256Hex(targetPath), SetupConfig.ParakeetSha256, StringComparison.OrdinalIgnoreCase))
                {
                    SafeDelete(partPath);
                    Report(3, "Installing Parakeet voice model", "Parakeet is already installed.", 98);
                    return;
                }
            }

            // Keep .part beside the target so Retry resumes instead of restarting the 697 MB download.
            DownloadWithResume(
                SetupConfig.ParakeetUrl,
                partPath,
                SetupConfig.ParakeetSizeBytes,
                delegate(long received, long total)
                {
                    long denom = total > 0 ? total : SetupConfig.ParakeetSizeBytes;
                    double frac = Math.Min(1.0, (double)received / denom);
                    string detail = string.Format("Downloading Parakeet ({0} / {1})", FormatBytes(received), FormatBytes(denom));
                    Report(3, "Installing Parakeet voice model", detail, 51 + frac * 44);
                });

            ThrowIfCancelled();
            Report(3, "Installing Parakeet voice model", "Verifying Parakeet integrity...", 96);
            FileInfo downloaded = new FileInfo(partPath);
            if (downloaded.Length != SetupConfig.ParakeetSizeBytes)
            {
                SafeDelete(partPath);
                throw new InvalidOperationException("Parakeet download size did not match the catalog.");
            }
            if (!string.Equals(ComputeSha256Hex(partPath), SetupConfig.ParakeetSha256, StringComparison.OrdinalIgnoreCase))
            {
                SafeDelete(partPath);
                throw new InvalidOperationException("Parakeet download failed SHA-256 verification.");
            }

            AtomicReplace(partPath, targetPath);
            Report(3, "Installing Parakeet voice model", "Parakeet installed.", 98);
        }

        private string DownloadText(string url)
        {
            HttpWebResponse response = OpenHttpsResponse(url, 0);
            using (response)
            using (Stream stream = response.GetResponseStream())
            using (StreamReader reader = new StreamReader(stream, Encoding.UTF8))
            {
                StringBuilder sb = new StringBuilder();
                char[] buffer = new char[4096];
                int read;
                while ((read = reader.Read(buffer, 0, buffer.Length)) > 0)
                {
                    ThrowIfCancelled();
                    sb.Append(buffer, 0, read);
                    if (sb.Length > 4 * 1024 * 1024)
                    {
                        throw new InvalidOperationException("Remote response exceeded the allowed size.");
                    }
                }
                return sb.ToString();
            }
        }

        private void DownloadWithResume(string url, string destinationPath, long expectedSize, Action<long, long> onProgress)
        {
            if (File.Exists(destinationPath))
            {
                FileInfo fi = new FileInfo(destinationPath);
                if (expectedSize > 0 && fi.Length == expectedSize)
                {
                    onProgress(fi.Length, expectedSize);
                    return;
                }
                if (expectedSize > 0 && fi.Length > expectedSize)
                {
                    SafeDelete(destinationPath);
                }
            }

            const int maxAttempts = 3;
            Exception lastError = null;
            for (int attempt = 1; attempt <= maxAttempts; attempt++)
            {
                ThrowIfCancelled();
                try
                {
                    long resumeFrom = File.Exists(destinationPath) ? new FileInfo(destinationPath).Length : 0;
                    if (expectedSize > 0 && resumeFrom == expectedSize)
                    {
                        onProgress(resumeFrom, expectedSize);
                        return;
                    }

                    using (HttpWebResponse response = OpenHttpsResponse(url, resumeFrom))
                    {
                        bool appended = response.StatusCode == HttpStatusCode.PartialContent && resumeFrom > 0;
                        if (!appended && resumeFrom > 0)
                        {
                            resumeFrom = 0;
                        }

                        long totalBytes = expectedSize;
                        if (totalBytes <= 0 && response.ContentLength > 0)
                        {
                            totalBytes = resumeFrom + response.ContentLength;
                        }

                        FileMode mode = appended ? FileMode.Append : FileMode.Create;
                        using (Stream input = response.GetResponseStream())
                        using (FileStream output = new FileStream(destinationPath, mode, FileAccess.Write, FileShare.None, DownloadBufferSize))
                        {
                            byte[] buffer = new byte[DownloadBufferSize];
                            long received = resumeFrom;
                            long lastReportTicks = 0;
                            int bytesRead;
                            while ((bytesRead = input.Read(buffer, 0, buffer.Length)) > 0)
                            {
                                ThrowIfCancelled();
                                output.Write(buffer, 0, bytesRead);
                                received += bytesRead;

                                long now = Environment.TickCount;
                                if (now - lastReportTicks >= 80 || now < lastReportTicks)
                                {
                                    lastReportTicks = now;
                                    onProgress(received, totalBytes);
                                }
                            }
                            onProgress(received, totalBytes);
                        }
                    }
                    return;
                }
                catch (OperationCanceledException)
                {
                    throw;
                }
                catch (Exception ex)
                {
                    lastError = ex;
                    if (attempt < maxAttempts)
                    {
                        Thread.Sleep(attempt * 1000);
                    }
                }
            }

            throw lastError ?? new InvalidOperationException("Download failed.");
        }

        private HttpWebResponse OpenHttpsResponse(string url, long resumeFrom)
        {
            string current = url;
            for (int hop = 0; hop <= MaxRedirects; hop++)
            {
                Uri uri;
                if (!Uri.TryCreate(current, UriKind.Absolute, out uri) ||
                    !string.Equals(uri.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase))
                {
                    throw new InvalidOperationException("Refused non-HTTPS download URL.");
                }

                HttpWebRequest request = (HttpWebRequest)WebRequest.Create(uri);
                request.Method = "GET";
                request.AllowAutoRedirect = false;
                request.UserAgent = UserAgent;
                request.Timeout = 30000;
                request.ReadWriteTimeout = 30000;
                if (resumeFrom > 0)
                {
                    request.AddRange(resumeFrom);
                }

                HttpWebResponse response;
                try
                {
                    response = (HttpWebResponse)request.GetResponse();
                }
                catch (WebException ex)
                {
                    HttpWebResponse errorResponse = ex.Response as HttpWebResponse;
                    if (errorResponse != null && (int)errorResponse.StatusCode == 416 && resumeFrom > 0)
                    {
                        errorResponse.Close();
                        resumeFrom = 0;
                        continue;
                    }
                    throw;
                }

                int code = (int)response.StatusCode;
                if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308)
                {
                    string location = response.Headers["Location"];
                    response.Close();
                    if (string.IsNullOrEmpty(location))
                    {
                        throw new InvalidOperationException("Redirect response was missing a Location header.");
                    }
                    Uri nextUri;
                    if (!Uri.TryCreate(uri, location, out nextUri))
                    {
                        throw new InvalidOperationException("Redirect response contained an invalid URL.");
                    }
                    current = nextUri.AbsoluteUri;
                    continue;
                }

                if (code < 200 || code >= 300)
                {
                    response.Close();
                    throw new InvalidOperationException(string.Format("Download server returned HTTP {0}.", code));
                }

                return response;
            }

            throw new InvalidOperationException("Too many redirects while downloading.");
        }

        private static string ExtractSafeZipAndFindExe(string zipPath, string destinationRoot, string targetExeName)
        {
            string fullRoot = Path.GetFullPath(destinationRoot);
            if (!fullRoot.EndsWith(Path.DirectorySeparatorChar.ToString(), StringComparison.Ordinal))
            {
                fullRoot += Path.DirectorySeparatorChar;
            }

            string foundExe = null;
            using (ZipArchive archive = ZipFile.OpenRead(zipPath))
            {
                foreach (ZipArchiveEntry entry in archive.Entries)
                {
                    string entryPath = Path.GetFullPath(Path.Combine(fullRoot, entry.FullName));
                    if (!entryPath.StartsWith(fullRoot, StringComparison.OrdinalIgnoreCase))
                    {
                        throw new InvalidOperationException("OpenCode archive contains an unsafe entry path.");
                    }
                    if (string.IsNullOrEmpty(entry.Name))
                    {
                        Directory.CreateDirectory(entryPath);
                        continue;
                    }
                    Directory.CreateDirectory(Path.GetDirectoryName(entryPath));
                    entry.ExtractToFile(entryPath, true);
                    if (string.Equals(entry.Name, targetExeName, StringComparison.OrdinalIgnoreCase))
                    {
                        foundExe = entryPath;
                    }
                }
            }
            return foundExe;
        }

        private static string FindInstalledAppDirectory()
        {
            string[] registryRoots = new[]
            {
                @"Software\Microsoft\Windows\CurrentVersion\Uninstall",
            };
            RegistryKey[] hives = new[] { Registry.CurrentUser, Registry.LocalMachine };

            foreach (RegistryKey hive in hives)
            {
                foreach (string rootPath in registryRoots)
                {
                    using (RegistryKey uninstall = hive.OpenSubKey(rootPath))
                    {
                        if (uninstall == null)
                        {
                            continue;
                        }
                        foreach (string subKeyName in uninstall.GetSubKeyNames())
                        {
                            using (RegistryKey subKey = uninstall.OpenSubKey(subKeyName))
                            {
                                if (subKey == null)
                                {
                                    continue;
                                }
                                string displayName = subKey.GetValue("DisplayName") as string;
                                if (string.IsNullOrEmpty(displayName) || !displayName.StartsWith("Von", StringComparison.OrdinalIgnoreCase))
                                {
                                    continue;
                                }
                                string installLocation = subKey.GetValue("InstallLocation") as string;
                                if (!string.IsNullOrEmpty(installLocation) && Directory.Exists(Path.Combine(installLocation, "resources")))
                                {
                                    return installLocation;
                                }
                                string displayIcon = subKey.GetValue("DisplayIcon") as string;
                                string iconDir = ExtractDirectoryFromCommand(displayIcon);
                                if (!string.IsNullOrEmpty(iconDir) && Directory.Exists(Path.Combine(iconDir, "resources")))
                                {
                                    return iconDir;
                                }
                                string uninstallString = subKey.GetValue("UninstallString") as string;
                                string uninstallDir = ExtractDirectoryFromCommand(uninstallString);
                                if (!string.IsNullOrEmpty(uninstallDir) && Directory.Exists(Path.Combine(uninstallDir, "resources")))
                                {
                                    return uninstallDir;
                                }
                            }
                        }
                    }
                }
            }

            string localPrograms = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs");
            string[] candidates = new[]
            {
                Path.Combine(localPrograms, SetupConfig.ProductName),
                Path.Combine(localPrograms, "Von (Beta)"),
                Path.Combine(localPrograms, "Von (Nightly)"),
                Path.Combine(localPrograms, "Von (Alpha)"),
                Path.Combine(localPrograms, "Von"),
                Path.Combine(localPrograms, "deckcode"),
            };
            foreach (string candidate in candidates)
            {
                if (Directory.Exists(Path.Combine(candidate, "resources")))
                {
                    return candidate;
                }
            }
            return null;
        }

        private static string ExtractDirectoryFromCommand(string raw)
        {
            if (string.IsNullOrEmpty(raw))
            {
                return null;
            }
            string value = raw.Trim();
            string pathPart = value;
            if (value.StartsWith("\"", StringComparison.Ordinal))
            {
                int endQuote = value.IndexOf('"', 1);
                if (endQuote > 1)
                {
                    pathPart = value.Substring(1, endQuote - 1);
                }
            }
            else
            {
                int comma = value.IndexOf(',');
                if (comma > 0)
                {
                    pathPart = value.Substring(0, comma);
                }
            }
            try
            {
                return Path.GetDirectoryName(pathPart);
            }
            catch
            {
                return null;
            }
        }

        private static void EnsureDirectoryWritable(string directory)
        {
            Directory.CreateDirectory(directory);
            string probe = Path.Combine(directory, ".von-write-probe-" + Guid.NewGuid().ToString("N"));
            try
            {
                File.WriteAllText(probe, "ok");
                File.Delete(probe);
            }
            catch (UnauthorizedAccessException)
            {
                throw new InvalidOperationException("Cannot write OpenCode and Parakeet into the Von folder. Please re-run Setup as administrator.");
            }
        }

        private static void LaunchInstalledApp(string appDir)
        {
            string[] preferred = new[]
            {
                Path.Combine(appDir, SetupConfig.ProductName + ".exe"),
                Path.Combine(appDir, "Von (Beta).exe"),
                Path.Combine(appDir, "Von (Nightly).exe"),
                Path.Combine(appDir, "Von (Alpha).exe"),
                Path.Combine(appDir, "Von.exe"),
            };
            foreach (string exe in preferred)
            {
                if (File.Exists(exe))
                {
                    Process.Start(new ProcessStartInfo(exe) { UseShellExecute = true });
                    return;
                }
            }
        }

        private static void VerifySha512Base64(string filePath, string expectedBase64)
        {
            using (SHA512 sha = SHA512.Create())
            using (FileStream fs = File.OpenRead(filePath))
            {
                string actual = Convert.ToBase64String(sha.ComputeHash(fs));
                if (!string.Equals(actual, expectedBase64.Trim(), StringComparison.Ordinal))
                {
                    throw new InvalidOperationException("Von installer failed SHA-512 integrity verification.");
                }
            }
        }

        private static string ComputeSha256Hex(string filePath)
        {
            using (SHA256 sha = SHA256.Create())
            using (FileStream fs = File.OpenRead(filePath))
            {
                byte[] hash = sha.ComputeHash(fs);
                StringBuilder sb = new StringBuilder(hash.Length * 2);
                foreach (byte b in hash)
                {
                    sb.Append(b.ToString("x2"));
                }
                return sb.ToString();
            }
        }

        private static void AtomicReplace(string stagedPath, string targetPath)
        {
            if (File.Exists(targetPath))
            {
                File.Delete(targetPath);
            }
            File.Move(stagedPath, targetPath);
        }

        private static bool IsSafeFileName(string name)
        {
            if (string.IsNullOrEmpty(name))
            {
                return false;
            }
            if (name.Contains("..") || name.Contains("/") || name.Contains("\\") || name.Contains(":"))
            {
                return false;
            }
            return true;
        }

        private static void SafeDelete(string path)
        {
            try
            {
                if (!string.IsNullOrEmpty(path) && File.Exists(path))
                {
                    File.Delete(path);
                }
            }
            catch
            {
            }
        }

        private static void SafeDeleteDirectory(string path)
        {
            try
            {
                if (!string.IsNullOrEmpty(path) && Directory.Exists(path))
                {
                    Directory.Delete(path, true);
                }
            }
            catch
            {
            }
        }

        private static string FormatBytes(long bytes)
        {
            double mb = bytes / (1024.0 * 1024.0);
            if (mb >= 100)
            {
                return string.Format("{0:0} MB", mb);
            }
            return string.Format("{0:0.0} MB", mb);
        }
    }

    internal sealed class RoundedProgressBar : Control
    {
        private double _value;

        public double Value
        {
            get { return _value; }
            set
            {
                _value = Math.Max(0, Math.Min(100, value));
                Invalidate();
            }
        }

        public RoundedProgressBar()
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer, true);
            Height = 6;
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            Rectangle track = new Rectangle(0, 0, Math.Max(1, Width - 1), Math.Max(1, Height - 1));
            using (GraphicsPath trackPath = CreateRoundRect(track, track.Height / 2))
            using (SolidBrush trackBrush = new SolidBrush(Color.FromArgb(46, 46, 54)))
            {
                e.Graphics.FillPath(trackBrush, trackPath);
            }

            int fillWidth = (int)Math.Round((_value / 100.0) * track.Width);
            if (fillWidth > 0)
            {
                Rectangle fill = new Rectangle(0, 0, Math.Max(track.Height, fillWidth), track.Height);
                if (fill.Width > track.Width)
                {
                    fill.Width = track.Width;
                }
                using (GraphicsPath fillPath = CreateRoundRect(fill, track.Height / 2))
                using (SolidBrush fillBrush = new SolidBrush(Color.FromArgb(245, 245, 247)))
                {
                    e.Graphics.FillPath(fillBrush, fillPath);
                }
            }
        }

        private static GraphicsPath CreateRoundRect(Rectangle bounds, int radius)
        {
            int diameter = Math.Max(2, radius * 2);
            GraphicsPath path = new GraphicsPath();
            path.AddArc(bounds.X, bounds.Y, diameter, diameter, 180, 90);
            path.AddArc(bounds.Right - diameter, bounds.Y, diameter, diameter, 270, 90);
            path.AddArc(bounds.Right - diameter, bounds.Bottom - diameter, diameter, diameter, 0, 90);
            path.AddArc(bounds.X, bounds.Bottom - diameter, diameter, diameter, 90, 90);
            path.CloseFigure();
            return path;
        }
    }

    internal sealed class SetupForm : Form
    {
        private readonly InstallOptions _options;
        private readonly Label _titleLabel;
        private readonly Label _stepLabel;
        private readonly Label _detailLabel;
        private readonly RoundedProgressBar _progressBar;
        private readonly Button _cancelButton;
        private readonly Button _retryButton;

        private InstallerEngine _engine;
        private Thread _worker;
        private bool _closingAfterComplete;
        private bool _isRunning;

        public int ExitCode { get; private set; }

        public SetupForm(InstallOptions options)
        {
            _options = options;
            ExitCode = 1;

            Text = "Von Setup";
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;
            MinimizeBox = true;
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(420, 178);
            BackColor = Color.FromArgb(18, 18, 22);
            ForeColor = Color.FromArgb(245, 245, 247);
            Font = new Font("Segoe UI", 9.5f, FontStyle.Regular);

            _titleLabel = new Label();
            _titleLabel.Text = "Setting up Von";
            _titleLabel.Font = new Font("Segoe UI", 14f, FontStyle.Bold);
            _titleLabel.ForeColor = Color.FromArgb(248, 248, 250);
            _titleLabel.Location = new Point(26, 22);
            _titleLabel.Size = new Size(368, 28);

            _stepLabel = new Label();
            _stepLabel.Text = "Preparing required components...";
            _stepLabel.Font = new Font("Segoe UI", 9.5f, FontStyle.Regular);
            _stepLabel.ForeColor = Color.FromArgb(212, 212, 218);
            _stepLabel.Location = new Point(26, 56);
            _stepLabel.Size = new Size(368, 22);

            _progressBar = new RoundedProgressBar();
            _progressBar.Location = new Point(26, 86);
            _progressBar.Size = new Size(368, 7);

            _detailLabel = new Label();
            _detailLabel.Text = "Includes Von, OpenCode, and Parakeet voice model.";
            _detailLabel.Font = new Font("Segoe UI", 8.5f, FontStyle.Regular);
            _detailLabel.ForeColor = Color.FromArgb(148, 148, 160);
            _detailLabel.Location = new Point(26, 101);
            _detailLabel.Size = new Size(368, 24);

            _retryButton = new Button();
            _retryButton.Text = "Retry";
            _retryButton.Size = new Size(88, 30);
            _retryButton.Location = new Point(210, 134);
            _retryButton.FlatStyle = FlatStyle.Flat;
            _retryButton.FlatAppearance.BorderSize = 0;
            _retryButton.BackColor = Color.FromArgb(245, 245, 247);
            _retryButton.ForeColor = Color.FromArgb(18, 18, 22);
            _retryButton.Visible = false;
            _retryButton.Click += delegate
            {
                StartInstall();
            };

            _cancelButton = new Button();
            _cancelButton.Text = "Cancel";
            _cancelButton.Size = new Size(88, 30);
            _cancelButton.Location = new Point(306, 134);
            _cancelButton.FlatStyle = FlatStyle.Flat;
            _cancelButton.FlatAppearance.BorderColor = Color.FromArgb(62, 62, 72);
            _cancelButton.BackColor = Color.FromArgb(28, 28, 34);
            _cancelButton.ForeColor = Color.FromArgb(230, 230, 235);
            _cancelButton.Click += delegate
            {
                if (_isRunning && _engine != null)
                {
                    _cancelButton.Enabled = false;
                    _stepLabel.Text = "Cancelling...";
                    _engine.Cancel();
                }
                else
                {
                    Close();
                }
            };

            Controls.Add(_titleLabel);
            Controls.Add(_stepLabel);
            Controls.Add(_progressBar);
            Controls.Add(_detailLabel);
            Controls.Add(_retryButton);
            Controls.Add(_cancelButton);

            Shown += delegate
            {
                StartInstall();
            };
            FormClosing += OnFormClosing;
        }

        private void OnFormClosing(object sender, FormClosingEventArgs e)
        {
            if (_isRunning && !_closingAfterComplete && _engine != null)
            {
                _engine.Cancel();
            }
        }

        private void StartInstall()
        {
            _isRunning = true;
            _retryButton.Visible = false;
            _cancelButton.Enabled = true;
            _cancelButton.Text = "Cancel";
            _titleLabel.Text = "Setting up Von";
            _stepLabel.ForeColor = Color.FromArgb(212, 212, 218);
            _stepLabel.Text = "Starting...";
            _detailLabel.Text = "Von, OpenCode, and Parakeet are required and will be installed now.";
            _progressBar.Value = 1;

            _engine = new InstallerEngine(_options, delegate(InstallProgress progress)
            {
                if (IsDisposed)
                {
                    return;
                }
                try
                {
                    BeginInvoke((MethodInvoker)delegate
                    {
                        if (IsDisposed)
                        {
                            return;
                        }
                        _stepLabel.Text = string.Format("Step {0} of {1} — {2}", progress.StepIndex, progress.StepCount, progress.StepLabel);
                        _detailLabel.Text = progress.Detail;
                        _progressBar.Value = progress.OverallPercent;
                        if (progress.IsComplete)
                        {
                            ExitCode = 0;
                            _isRunning = false;
                            _closingAfterComplete = true;
                            Close();
                        }
                    });
                }
                catch
                {
                }
            });

            _worker = new Thread(delegate()
            {
                try
                {
                    _engine.Run();
                }
                catch (OperationCanceledException)
                {
                    PostFailure("Installation cancelled", "No partial files were promoted.", false);
                }
                catch (Exception ex)
                {
                    PostFailure("Setup could not finish", ex.Message, true);
                }
            });
            _worker.IsBackground = true;
            _worker.Start();
        }

        private void PostFailure(string title, string message, bool allowRetry)
        {
            if (IsDisposed)
            {
                return;
            }
            try
            {
                BeginInvoke((MethodInvoker)delegate
                {
                    if (IsDisposed)
                    {
                        return;
                    }
                    _isRunning = false;
                    ExitCode = 1;
                    _titleLabel.Text = title;
                    _stepLabel.ForeColor = Color.FromArgb(248, 113, 113);
                    _stepLabel.Text = "All required components must finish installing.";
                    _detailLabel.Text = message;
                    _retryButton.Visible = allowRetry;
                    _cancelButton.Enabled = true;
                    _cancelButton.Text = "Close";
                });
            }
            catch
            {
            }
        }
    }
}
