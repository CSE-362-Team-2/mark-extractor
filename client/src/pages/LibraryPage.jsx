import DocumentTable from "../components/DocumentTable.jsx";
import FileButton from "../components/FileButton.jsx";
import BorderBeam from "../components/fx/BorderBeam.jsx";
import PointField from "../components/fx/PointField.jsx";
import WordReveal from "../components/fx/WordReveal.jsx";
import TransformationVisual from "../components/TransformationVisual.jsx";
import NumberTicker from "../components/fx/NumberTicker.jsx";
import { followPointer } from "../components/fx/spotlight.js";
import Icon from "../components/Icon.jsx";
import PageHeading from "../components/PageHeading.jsx";
import { useDocuments } from "../context/documents.js";
import { motion } from "motion/react";

const STEPS = [
  [
    "Bring your marksheet",
    "One file, all its pages. Printed PDFs and scanned images work here.",
  ],
  [
    "Check the right details",
    "See each roll and mark beside its original row. Correct anything that needs a look.",
  ],
  [
    "Leave with a spreadsheet",
    "Export to Excel with decimal marks, roll numbers, and review notes intact.",
  ],
];

export default function LibraryPage() {
  const { importFile, openUpload, documents, loading } = useDocuments();
  // The introduction is for an empty library. Wait for the answer before showing it.
  const empty = !loading && documents.length === 0;
  const returning = documents.length > 0;
  return (
    <>
      <PageHeading
        eyebrow={empty ? "A LITTLE LESS DATA ENTRY" : "YOUR WORKSPACE"}
        title={empty ? "From marksheet to spreadsheet." : "Your documents."}
        description={empty
          ? "Extract rolls and marks. Check the details. Get on with your day."
          : "Pick up where you left off, or bring in another marksheet."}
      >
        <button className="button secondary" onClick={() => openUpload()}>
          <Icon name="plus" />
          New document
        </button>
      </PageHeading>

      {empty && (
        <motion.div
          className="home-grid"
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
        >
          <div className="upload-panel spotlight" onPointerMove={followPointer}>
            <PointField shape="sheet" scan count={620} area={{ top: 0.08, right: 0.12, bottom: 0.32, left: 0.12 }} />
            <BorderBeam duration={12} />
            <motion.div
              className="upload-art"
              initial={{ opacity: 0, rotate: -11, y: 9, scale: 0.88 }}
              animate={{ opacity: 1, rotate: -5, y: 0, scale: 1 }}
              transition={{ delay: 0.12, duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
            >
              <Icon name="scan-file" />
              <span className="art-plus">+</span>
            </motion.div>
            <span className="small-pill">START WITH A MARKSHEET</span>
            <h2>Drop your document here</h2>
            <p>
              A PDF, a scanned sheet, or a photo.
              <br />
              We’ll take care of the numbers.
            </p>
            <FileButton icon="upload" onFile={importFile} />
            <span className="upload-formats">
              PDF, PNG, JPG, TIFF & more · Up to 50 MB
            </span>
            <div className="upload-privacy">
              <Icon name="shield" />
              Read on our own server, never sent to a cloud OCR service.
            </div>
          </div>

          <div className="intro-panel">
            <div className="eyebrow">A LITTLE MAGIC, A LOT OF CONTROL</div>
            <h2><WordReveal text="Watch the busywork disappear." /></h2>
            <p>One clear flow from a paper page to a spreadsheet you can trust.</p>
            <TransformationVisual />
            <div className="hero-steps">
              {STEPS.map(([title], index) => (
                <motion.div
                  className="workflow-step"
                  key={title}
                  initial={{ opacity: 0, x: 14 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: 0.16 + index * 0.09, duration: 0.38 }}
                >
                  <span className="step-number">0{index + 1}</span>
                  <div><h3>{title}</h3></div>
                </motion.div>
              ))}
            </div>
            <div className="intro-note">
              <Icon name="check-circle" />
              Reviews save automatically as you work.
            </div>
          </div>
        </motion.div>
      )}

      {returning && (
        <motion.div className="workspace-metrics" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ staggerChildren: .07 }}>
          {[
            ["READY TO REVIEW", documents.filter((item) => item.status === "ready").length, "ready"],
            ["ROWS EXTRACTED", documents.reduce((sum, item) => sum + (item.row_count || 0), 0), "rows"],
            ["NEED A LOOK", documents.reduce((sum, item) => sum + (item.review_count || 0), 0), "review"],
          ].map(([label, value, kind], index) => (
            <motion.div className={`metric-card metric-${kind}`} key={label} initial={{ opacity: 0, y: 14, scale: .98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ delay: index * .07, duration: .35 }}>
              <span>{label}</span>
              <strong><NumberTicker value={value} /></strong>
              <i aria-hidden="true" />
            </motion.div>
          ))}
        </motion.div>
      )}

      <DocumentTable />
    </>
  );
}
