// @effect-diagnostics nodeBuiltinImport:off globalConsole:off - Standalone Node build script invoking csc.exe outside an Effect runtime.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

const DEFAULT_REPOSITORY = "VonAgents/Von-desktop";
const DEFAULT_ARCH = "x64";
const DEFAULT_SPEECH_MODEL_ID = "handy-computer/parakeet-unified-en-0.6b-gguf";

interface SpeechCatalogModel {
  readonly id: string;
  readonly revision: string;
  readonly filename: string;
  readonly size: number;
  readonly sha256: string;
}

interface SpeechCatalog {
  readonly models: ReadonlyArray<SpeechCatalogModel>;
}

function parseArg(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  if (index === -1 || index + 1 >= process.argv.length) return undefined;
  return process.argv[index + 1]?.trim();
}

function escapeCSharpString(value: string): string {
  return JSON.stringify(value);
}

function findCscCompiler(): string {
  const winDir = process.env.WINDIR ?? process.env.SystemRoot ?? "C:\\Windows";
  const candidates = [
    NodePath.join(winDir, "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe"),
    NodePath.join(winDir, "Microsoft.NET", "Framework", "v4.0.30319", "csc.exe"),
  ];
  for (const candidate of candidates) {
    if (NodeFS.existsSync(candidate)) return candidate;
  }
  throw new Error(
    "Could not find the Windows .NET Framework 4.x C# compiler (csc.exe). Run this script on Windows.",
  );
}

function main() {
  // oxlint-disable-next-line deckcode/no-global-process-runtime -- Standalone build script outside the Effect runtime.
  if (NodeOS.platform() !== "win32") {
    throw new Error("The Windows web bootstrapper must be compiled on Windows.");
  }

  const repoRoot = process.cwd();
  const arch = (parseArg("--arch") ?? DEFAULT_ARCH).toLowerCase();
  if (arch !== "x64" && arch !== "arm64") {
    throw new Error(`Unsupported architecture "${arch}". Expected "x64" or "arm64".`);
  }

  const repository = (
    parseArg("--repo") ??
    process.env.DECKCODE_DESKTOP_UPDATE_REPOSITORY ??
    process.env.GITHUB_REPOSITORY ??
    DEFAULT_REPOSITORY
  ).trim();
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/u.test(repository)) {
    throw new Error(`Invalid repository "${repository}".`);
  }

  const desktopPkg = JSON.parse(
    NodeFS.readFileSync(NodePath.join(repoRoot, "apps", "desktop", "package.json"), "utf8"),
  ) as { readonly productName?: string };
  const productName = desktopPkg.productName?.trim() || "Von";

  const catalog = JSON.parse(
    NodeFS.readFileSync(
      NodePath.join(repoRoot, "apps", "server", "src", "speech", "catalog.json"),
      "utf8",
    ),
  ) as SpeechCatalog;
  const model = catalog.models.find((entry) => entry.id === DEFAULT_SPEECH_MODEL_ID);
  if (!model) {
    throw new Error(
      `Default speech model "${DEFAULT_SPEECH_MODEL_ID}" is missing from catalog.json.`,
    );
  }
  const parakeetUrl = `https://huggingface.co/${model.id}/resolve/${model.revision}/${model.filename}`;

  const iconCandidate =
    parseArg("--icon") ?? NodePath.join(repoRoot, "assets", "prod", "deck-black-web-favicon.ico");
  const iconArgs = NodeFS.existsSync(iconCandidate) ? [`/win32icon:${iconCandidate}`] : [];

  const sourcePath = NodePath.join(repoRoot, "scripts", "windows-bootstrapper", "VonSetup.cs");
  const outDir = NodePath.resolve(repoRoot, parseArg("--out-dir") ?? "release");
  const outName = parseArg("--out-name") ?? "von.exe";
  NodeFS.mkdirSync(outDir, { recursive: true });
  const outPath = NodePath.join(outDir, outName);

  const tempDir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "von-bootstrapper-"));
  try {
    const configPath = NodePath.join(tempDir, "VonSetupConfig.g.cs");
    const configSource = `namespace VonBootstrapper
{
    internal static class SetupConfig
    {
        public const string ProductName = ${escapeCSharpString(productName)};
        public const string Repository = ${escapeCSharpString(repository)};
        public const string Arch = ${escapeCSharpString(arch)};
        public const string ParakeetFilename = ${escapeCSharpString(model.filename)};
        public const long ParakeetSizeBytes = ${model.size}L;
        public const string ParakeetSha256 = ${escapeCSharpString(model.sha256.toLowerCase())};
        public const string ParakeetUrl = ${escapeCSharpString(parakeetUrl)};
    }
}
`;
    NodeFS.writeFileSync(configPath, configSource, "utf8");

    const csc = findCscCompiler();
    const args = [
      "/nologo",
      "/target:winexe",
      "/optimize+",
      "/platform:anycpu",
      `/out:${outPath}`,
      ...iconArgs,
      "/r:System.dll",
      "/r:System.Core.dll",
      "/r:System.Drawing.dll",
      "/r:System.Windows.Forms.dll",
      "/r:System.IO.Compression.dll",
      "/r:System.IO.Compression.FileSystem.dll",
      sourcePath,
      configPath,
    ];

    const result = NodeChildProcess.spawnSync(csc, args, { stdio: "inherit" });
    if (result.error) throw result.error;
    if (result.status !== 0) {
      process.exit(result.status ?? 1);
    }

    const sizeBytes = NodeFS.statSync(outPath).size;
    console.log(
      `[windows-bootstrapper] Built ${outPath} (${(sizeBytes / 1024).toFixed(1)} KB, repo=${repository}, arch=${arch})`,
    );
  } finally {
    NodeFS.rmSync(tempDir, { recursive: true, force: true });
  }
}

main();
