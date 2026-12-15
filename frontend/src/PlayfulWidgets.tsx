import { useEffect, useState } from "react";

export function useCountUp(target: number | null, durationMs = 750): number | null {
  const [display, setDisplay] = useState<number | null>(target === null ? null : 0);

  useEffect(() => {
    if (target === null) {
      setDisplay(null);
      return;
    }
    const endValue = Math.round(target);
    let frameId = 0;
    const startTime = performance.now();

    function step(now: number) {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(Math.round(endValue * eased));
      if (progress < 1) {
        frameId = window.requestAnimationFrame(step);
      }
    }

    frameId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(frameId);
  }, [target, durationMs]);

  return display;
}

export function ScoreRing({
  score,
  size = 92,
  strokeWidth = 8,
  colorVar = "var(--accent)",
  label,
}: {
  score: number | null;
  size?: number;
  strokeWidth?: number;
  colorVar?: string;
  label: string;
}) {
  const animated = useCountUp(score, 850);
  const clamped = score === null ? 0 : Math.max(0, Math.min(100, score));
  const [mountedWidth, setMountedWidth] = useState(0);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => setMountedWidth(clamped));
    return () => window.cancelAnimationFrame(id);
  }, [clamped]);

  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (mountedWidth / 100) * circumference;

  return (
    <div
      className="score-ring"
      style={{ width: size, height: size }}
      role="progressbar"
      aria-label={`${label}: ${score === null ? "unavailable" : Math.round(score)} out of 100`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={score === null ? undefined : Math.round(score)}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle
          className="score-ring-track"
          cx={size / 2}
          cy={size / 2}
          r={radius}
          strokeWidth={strokeWidth}
        />
        <circle
          className="score-ring-fill"
          cx={size / 2}
          cy={size / 2}
          r={radius}
          strokeWidth={strokeWidth}
          stroke={colorVar}
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
      </svg>
      <div className="score-ring-center">
        <strong>{animated === null ? "—" : animated}</strong>
        <span>/100</span>
      </div>
    </div>
  );
}

const ANALYSIS_STAGES = [
  "Reading document structure, headings, and embedded links",
  "Evaluating readability, SEO signals, and keyword intent",
  "Drafting fact-checked rewrites and projected score gains",
  "Assembling your optimized copy and interactive static page",
];

const EDITORIAL_TIPS = [
  "Case studies with two or more verified project metrics earn stronger Content Quality scores.",
  "Keeping paragraphs under 120 words helps busy buyers scan your engineering outcomes quickly.",
  "Mixing internal service links with authoritative documentation lifts your Links score naturally.",
  "Once analysis finishes, you can test three visual styles in the Static Page Preview tab.",
];

export function AnalysisProgress({ filename }: { filename: string }) {
  const [stageIndex, setStageIndex] = useState(0);
  const [tipIndex, setTipIndex] = useState(0);

  useEffect(() => {
    const stageTimer = window.setInterval(() => {
      setStageIndex((prev) => (prev < ANALYSIS_STAGES.length - 1 ? prev + 1 : prev));
    }, 2800);
    const tipTimer = window.setInterval(() => {
      setTipIndex((prev) => (prev + 1) % EDITORIAL_TIPS.length);
    }, 4200);
    return () => {
      window.clearInterval(stageTimer);
      window.clearInterval(tipTimer);
    };
  }, []);

  const progressPercent = Math.round(((stageIndex + 1) / ANALYSIS_STAGES.length) * 92);

  return (
    <div className="analysis-progress" role="status" aria-live="polite">
      <div className="analysis-progress-head">
        <strong>Auditing {filename}</strong>
        <span className="tabular-num">{progressPercent}%</span>
      </div>
      <div className="analysis-progress-bar" aria-hidden="true">
        <span style={{ width: `${progressPercent}%` }} />
      </div>
      <ul className="analysis-stages">
        {ANALYSIS_STAGES.map((stage, idx) => {
          const state = idx < stageIndex ? "done" : idx === stageIndex ? "active" : "pending";
          return (
            <li key={stage} className={`stage-item stage-${state}`}>
              <span className="stage-badge" aria-hidden="true">
                {state === "done" ? "✓" : state === "active" ? "…" : ""}
              </span>
              <span>{stage}</span>
            </li>
          );
        })}
      </ul>
      <p className="analysis-tip">{EDITORIAL_TIPS[tipIndex]}</p>
    </div>
  );
}

const CONFETTI_PIECES = [
  { x: "-64px", y: "-52px", rot: "-38deg", color: "#e05a3f", delay: "0ms" },
  { x: "-38px", y: "-68px", rot: "25deg", color: "#d97706", delay: "30ms" },
  { x: "-10px", y: "-74px", rot: "-18deg", color: "#15803d", delay: "60ms" },
  { x: "18px", y: "-70px", rot: "44deg", color: "#9333ea", delay: "20ms" },
  { x: "46px", y: "-58px", rot: "-30deg", color: "#e05a3f", delay: "50ms" },
  { x: "68px", y: "-36px", rot: "52deg", color: "#d97706", delay: "80ms" },
  { x: "-52px", y: "-24px", rot: "64deg", color: "#0f766e", delay: "40ms" },
  { x: "56px", y: "-14px", rot: "-48deg", color: "#15803d", delay: "70ms" },
  { x: "-24px", y: "-42px", rot: "16deg", color: "#9333ea", delay: "90ms" },
  { x: "28px", y: "-44px", rot: "-22deg", color: "#0f766e", delay: "10ms" },
];

export function CelebrationToast({ message }: { message: string }) {
  if (!message) return null;
  return (
    <div className="celebration-toast" role="status" aria-live="polite">
      <div className="confetti-origin" aria-hidden="true">
        {CONFETTI_PIECES.map((piece, index) => (
          <span
            key={index}
            className="confetti-piece"
            style={{
              background: piece.color,
              animationDelay: piece.delay,
              ["--cx" as string]: piece.x,
              ["--cy" as string]: piece.y,
              ["--cr" as string]: piece.rot,
            }}
          />
        ))}
      </div>
      <span className="celebration-check" aria-hidden="true">✓</span>
      <span>{message}</span>
    </div>
  );
}
