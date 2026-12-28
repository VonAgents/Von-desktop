import { useEffect, useId, useRef } from "react";

import { cn } from "~/lib/utils";

const DECK_LOGO_EXACT_PATH =
  "M0 0 C0.66 0 1.32 0 2 0 C12.29 0.02 22.15 0.56 32.31 2.19 C33.65 2.35 34.98 2.51 36.31 2.67 C58.21 5.5 79.64 13.36 99.31 23.19 C100.04 23.54 100.77 23.9 101.53 24.26 C118.09 32.35 132.55 43.02 146.31 55.19 C147.23 55.98 148.15 56.78 149.09 57.59 C154.28 62.15 158.88 66.9 163.31 72.19 C164.12 73.1 164.93 74.01 165.77 74.95 C187.18 99.17 202.91 129.47 209.83 161.08 C210.43 163.72 211.13 166.32 211.81 168.94 C218.2 194.45 217.98 222.12 214.59 248.07 C214.32 250.1 214.09 252.14 213.88 254.18 C207.34 310.4 173.44 366.33 129.38 401.23 C106.82 418.6 81.81 432.5 54.31 440.19 C53.39 440.47 52.46 440.75 51.51 441.05 C43.65 443.38 35.61 444.63 27.52 445.85 C25.58 446.15 23.65 446.48 21.72 446.82 C-22.69 453.79 -71.45 444.72 -110.69 423.19 C-111.3 422.85 -111.91 422.52 -112.55 422.17 C-116.64 419.92 -120.67 417.57 -124.69 415.19 C-126.05 414.39 -126.05 414.39 -127.44 413.59 C-143.76 403.71 -159.62 389.96 -171.69 375.19 C-172.65 374.06 -173.61 372.93 -174.57 371.81 C-182.4 362.55 -189.16 352.88 -195.34 342.45 C-196.18 341.04 -197.04 339.62 -197.9 338.22 C-209.56 319.33 -216.78 294.95 -220.69 273.19 C-220.9 272.13 -220.9 272.13 -221.12 271.06 C-223.88 257.35 -224 243.56 -224.06 229.62 C-224.07 228.72 -224.08 227.82 -224.09 226.89 C-224.21 208.58 -222.15 190.88 -217.25 173.21 C-216.64 171.03 -216.07 168.85 -215.5 166.66 C-199.69 107.08 -158.48 56.6 -105.57 25.74 C-73.16 7.53 -36.9 -0.03 0 0 Z M-134.07 80.5 C-136 83.02 -137.85 85.6 -139.69 88.19 C-140.29 89.01 -140.9 89.83 -141.53 90.68 C-154.02 107.94 -164.3 127.24 -171.69 147.19 C-172.05 148.09 -172.42 148.99 -172.8 149.93 C-190.6 195.06 -182.81 254.72 -164.23 298.38 C-163.08 300.99 -161.89 303.59 -160.69 306.19 C-160.29 307.05 -159.9 307.91 -159.49 308.8 C-152.25 324.34 -143.58 338.91 -132.69 352.19 C-131.72 353.43 -131.72 353.43 -130.73 354.7 C-126.67 359.89 -122.45 364.64 -117.69 369.19 C-112.69 374.19 -112.69 374.19 -111.23 375.82 C-87.4 401.52 -51.09 416.48 -17.17 421.8 C-15.01 422.14 -12.85 422.5 -10.7 422.88 C11.25 426.33 33.13 423.72 54.62 418.75 C55.47 418.56 56.31 418.36 57.17 418.17 C62.12 416.95 66.63 415.32 71.23 413.14 C73.43 412.13 75.66 411.31 77.94 410.5 C94.32 403.97 108.64 392.18 121.31 380.19 C122.56 379.02 122.56 379.02 123.84 377.82 C130.1 371.78 135.33 365.31 140.31 358.19 C141.02 357.2 141.73 356.21 142.45 355.19 C175.78 306.22 180.85 243.31 170.94 186.12 C170.56 184.13 170.15 182.15 169.73 180.17 C169.3 178.11 168.9 176.04 168.51 173.97 C165.63 159.57 160.25 143.58 148.31 134.19 C140.79 129.89 133.96 127.02 125.28 127.14 C124.07 127.15 122.85 127.16 121.59 127.18 C120.27 127.19 118.95 127.21 117.59 127.23 C116.21 127.24 114.82 127.25 113.44 127.26 C107.58 127.31 101.73 127.35 95.87 127.43 C75.61 127.71 56.24 127.51 37.31 119.19 C36.35 118.77 35.39 118.35 34.41 117.92 C9.99 106.49 -5.34 84.7 -19.33 62.59 C-25.49 52.98 -32.79 45.01 -42.69 39.19 C-43.42 38.75 -44.15 38.32 -44.91 37.87 C-77.57 21.79 -115.65 57.25 -134.07 80.5 Z ";

// Matched 24-segment closed CW cubic Bezier loops in viewBox (146 170 464 476) space.
// Morphing logo -> convex ring -> crescent prevents any detached sliver during the transition.
const OUTER_RING_PATH =
  "M537.2 245.4 C550.6 259.2 562.7 275.3 571.8 292.2 C580.9 309.2 587.5 328.2 591.8 346.9 C596.0 365.7 597.8 385.6 597.3 404.8 C596.9 424.1 594.1 443.9 589.0 462.5 C583.8 481.1 576.2 499.6 566.5 516.2 C556.9 532.9 544.7 548.8 531.2 562.6 C517.7 576.3 502.1 588.9 485.6 598.8 C469.1 608.7 450.7 616.7 432.1 621.9 C413.6 627.0 393.7 629.7 374.4 629.8 C355.2 629.9 335.2 627.5 316.6 622.5 C298.1 617.6 279.6 609.7 262.9 600.0 C246.3 590.4 230.2 578.4 216.7 564.7 C203.2 551.0 191.2 534.7 182.1 517.8 C173.0 500.9 166.1 482.1 161.9 463.3 C157.6 444.6 156.1 424.6 156.6 405.3 C157.2 386.0 159.9 366.3 165.1 347.7 C170.3 329.2 178.1 310.7 187.7 294.0 C197.3 277.3 209.4 261.4 222.8 247.5 C236.2 233.7 251.7 221.0 268.2 211.0 C284.6 201.1 303.1 193.1 321.6 188.1 C340.1 183.1 360.1 180.9 379.4 180.8 C398.7 180.8 418.6 182.7 437.2 187.5 C455.9 192.4 474.4 200.1 491.1 209.8 C507.7 219.4 523.7 231.7 537.2 245.4 Z";

const INNER_LOGO_PATH =
  "M476.6 308.2 C492.8 309.8 513.1 305.2 525.2 312.9 C537.2 320.6 544.0 339.3 549.1 354.3 C554.2 369.4 554.8 386.9 555.6 403.3 C556.4 419.7 556.1 436.4 553.8 452.6 C551.5 468.8 547.6 485.2 541.6 500.4 C535.5 515.5 527.6 530.6 517.7 543.5 C507.8 556.4 495.6 568.5 482.3 577.8 C469.0 587.0 453.5 594.4 437.9 599.0 C422.4 603.5 405.3 605.5 389.0 605.2 C372.7 604.9 355.9 602.0 340.3 597.4 C324.7 592.8 308.9 586.3 295.2 577.6 C281.5 568.8 269.2 557.2 258.1 545.1 C247.1 533.0 237.3 519.4 229.2 505.2 C221.0 491.0 214.4 475.5 209.4 459.9 C204.4 444.4 200.9 427.9 199.3 411.6 C197.7 395.4 197.4 378.4 199.9 362.4 C202.4 346.3 207.7 330.2 214.2 315.2 C220.6 300.2 229.0 285.6 238.6 272.3 C248.2 259.1 258.8 245.3 271.6 235.7 C284.4 226.2 301.3 214.9 315.5 215.2 C329.8 215.4 345.4 227.1 357.2 237.4 C369.0 247.8 374.7 266.2 386.4 277.2 C398.1 288.2 412.5 298.3 427.6 303.5 C442.6 308.6 460.3 306.7 476.6 308.2 Z";

const INNER_ROUND_PATH =
  "M536.2 253.4 C547.4 264.9 557.4 278.3 565.3 292.3 C573.1 306.3 579.3 321.8 583.3 337.4 C587.3 352.9 589.3 369.5 589.1 385.6 C588.9 401.6 586.5 418.2 582.2 433.6 C577.8 449.1 571.2 464.5 563.0 478.3 C554.9 492.1 544.5 505.2 533.0 516.4 C521.5 527.7 508.1 537.7 494.1 545.5 C480.2 553.4 464.6 559.6 449.1 563.6 C433.5 567.6 416.9 569.5 400.9 569.3 C384.8 569.2 368.2 566.8 352.8 562.4 C337.3 558.1 322.0 551.5 308.2 543.3 C294.4 535.1 281.2 524.8 270.0 513.3 C258.8 501.8 248.8 488.4 240.9 474.4 C233.0 460.4 226.8 444.9 222.9 429.3 C218.9 413.8 216.9 397.2 217.1 381.1 C217.3 365.1 219.7 348.5 224.0 333.1 C228.4 317.6 234.9 302.2 243.1 288.4 C251.3 274.6 261.7 261.5 273.1 250.3 C284.6 239.1 298.0 229.0 312.0 221.2 C326.0 213.3 341.6 207.1 357.1 203.1 C372.6 199.2 389.3 197.2 405.3 197.4 C421.4 197.6 437.9 199.9 453.4 204.3 C468.8 208.6 484.2 215.2 498.0 223.4 C511.8 231.6 525.0 241.9 536.2 253.4 Z";

const INNER_CRESCENT_PATH =
  "M622.8 179.3 C635.6 192.3 647.0 207.6 655.9 223.6 C664.9 239.5 672.0 257.2 676.5 274.9 C681.0 292.7 683.3 311.6 683.1 329.9 C682.9 348.2 680.1 367.1 675.2 384.7 C670.2 402.3 662.7 419.8 653.4 435.6 C644.1 451.3 632.3 466.3 619.2 479.1 C606.1 491.8 590.8 503.3 574.9 512.2 C558.9 521.2 541.2 528.3 523.5 532.8 C505.8 537.3 486.8 539.6 468.5 539.3 C450.3 539.1 431.4 536.4 413.8 531.5 C396.2 526.5 378.6 519.0 362.9 509.7 C347.2 500.3 332.2 488.5 319.4 475.5 C306.6 462.4 295.2 447.1 286.2 431.2 C277.3 415.2 270.2 397.5 265.7 379.8 C261.1 362.1 258.9 343.1 259.1 324.8 C259.3 306.5 262.0 287.7 267.0 270.0 C271.9 252.4 279.4 234.9 288.8 219.2 C298.1 203.4 309.9 188.4 323.0 175.7 C336.1 162.9 351.3 151.5 367.3 142.5 C383.2 133.6 400.9 126.5 418.7 121.9 C436.4 117.4 455.3 115.2 473.6 115.4 C491.9 115.6 510.8 118.3 528.4 123.3 C546.0 128.2 563.5 135.7 579.3 145.0 C595.0 154.4 610.0 166.2 622.8 179.3 Z";

const MORPH_VALUES = [
  INNER_LOGO_PATH,
  INNER_ROUND_PATH,
  INNER_CRESCENT_PATH,
  INNER_CRESCENT_PATH,
  INNER_ROUND_PATH,
  INNER_LOGO_PATH,
].join(";");

import { prefersReducedMotion } from "./spring";

function OcChatLogoMarkSvg({
  className,
  active,
}: {
  readonly className?: string | undefined;
  readonly active: boolean;
}) {
  const maskId = `oc-chat-logo-mask-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const animRef = useRef<SVGAnimateElement>(null);

  // oxlint-disable-next-line deckcode/no-unreasoned-state-sync -- syncs imperative SVG SMIL beginElement/endElement lifecycle with active state
  useEffect(() => {
    const anim = animRef.current;
    if (!anim) return;
    if (!active || prefersReducedMotion()) {
      if (typeof anim.endElement === "function") {
        try {
          anim.endElement();
        } catch {
          // Ignore SVG engines that throw when ending an unstarted animation.
        }
      }
      return;
    }
    if (typeof anim.beginElement === "function") {
      try {
        anim.beginElement();
      } catch {
        // Fallback for non-SMIL environments: CSS still renders the active logo.
      }
    }
    return () => {
      if (typeof anim.endElement === "function") {
        try {
          anim.endElement();
        } catch {
          // Ignore teardown errors when the SVG node is already detached.
        }
      }
    };
  }, [active]);

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="146 170 464 476"
      fill="none"
      aria-hidden="true"
      data-active={active ? "true" : "false"}
      className={cn("oc-chat-logo-mark", className)}
    >
      <defs>
        <mask id={maskId} maskUnits="userSpaceOnUse" x="100" y="100" width="620" height="620">
          <path d={OUTER_RING_PATH} className="oc-chat-logo-mask-base" />
          <path d={INNER_LOGO_PATH} className="oc-chat-logo-cutout">
            <animate
              ref={animRef}
              attributeName="d"
              begin="indefinite"
              dur="2.8s"
              repeatCount="indefinite"
              calcMode="spline"
              keyTimes="0;0.22;0.46;0.56;0.78;1"
              keySplines="0.45 0 0.55 1;0.35 0 0.25 1;0.45 0 0.55 1;0.45 0 0.55 1;0.35 0 0.25 1"
              values={MORPH_VALUES}
            />
          </path>
        </mask>
      </defs>
      <rect
        className="oc-chat-logo-animated"
        x="146"
        y="170"
        width="464"
        height="476"
        fill="currentColor"
        mask={`url(#${maskId})`}
      />
      <path
        className="oc-chat-logo-static"
        d={DECK_LOGO_EXACT_PATH}
        fill="currentColor"
        transform="translate(380.6875,180.8125)"
      />
    </svg>
  );
}

/**
 * Smooth crescent-morphing Von logo indicator for Chat mode working states.
 * Morphs the inner cutout directly in viewBox space: exact logo -> convex ring -> crescent -> back.
 * Reloads cleanly from frame 0 whenever `reloadKey` changes and stops when `active` becomes false.
 */
export function OcChatLogoMark({
  className,
  active = true,
  reloadKey,
}: {
  readonly className?: string | undefined;
  readonly active?: boolean | undefined;
  readonly reloadKey?: string | number | undefined;
}) {
  const svgKey = reloadKey === undefined ? undefined : String(reloadKey);
  return <OcChatLogoMarkSvg key={svgKey} className={className} active={active} />;
}

/** Backwards-compatible alias rendering the morphing Von logo indicator. */
export function OcChatDriftDots({
  className,
  active = true,
  reloadKey,
}: {
  readonly className?: string | undefined;
  readonly active?: boolean | undefined;
  readonly reloadKey?: string | number | undefined;
}) {
  return <OcChatLogoMark className={className} active={active} reloadKey={reloadKey} />;
}
