import { useEffect, useState } from "react";
import { useReducedMotion } from "motion/react";
import PointField from "./fx/PointField.jsx";

// A quiet, looping preview of the app's core transformation: a paper marksheet
// resolves into a clean spreadsheet. It is decorative and never delays work.
export default function TransformationVisual() {
  const reduce = useReducedMotion();
  const [animatedProgress, setProgress] = useState(0);
  const progress = reduce ? 1 : animatedProgress;

  useEffect(() => {
    if (reduce) return undefined;
    let frame;
    let start;
    let lastUpdate = 0;
    const tick = (now) => {
      if (start === undefined) start = now;
      if (now - lastUpdate > 45) {
        const phase = ((now - start) % 7200) / 7200;
        const eased = phase < 0.7 ? phase / 0.7 : 1;
        setProgress(eased);
        lastUpdate = now;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [reduce]);

  return (
    <div className="transformation-visual" aria-hidden="true">
      <div className="visual-kicker"><span /> EXTRACTION, MADE VISIBLE</div>
      <PointField shape="transfer" progress={progress} count={1500} area={{ top: 0.18, right: 0.08, bottom: 0.16, left: 0.08 }} />
      <div className="visual-index index-source"><span>01</span><b>MARKSHEET</b><small>original page</small></div>
      <div className="visual-index index-result"><span>02</span><b>STRUCTURED ROWS</b><small>ready to review</small></div>
      <div className="visual-status"><i /> ROLL <em>·</em> MARK <em>·</em> CONFIDENCE</div>
      <div className="visual-frame frame-left" />
      <div className="visual-frame frame-right" />
      <div className="visual-sweep" />
      <div className="visual-caption"><span>01</span><span className="caption-line" /><span>02</span><strong>FROM PAGE TO PRECISE DATA</strong></div>
    </div>
  );
}
