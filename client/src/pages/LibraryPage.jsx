import DocumentTable from "../components/DocumentTable.jsx";
import FileButton from "../components/FileButton.jsx";
import Icon from "../components/Icon.jsx";
import PageHeading from "../components/PageHeading.jsx";
import { useDocuments } from "../context/documents.js";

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
  const { importFile, openUpload } = useDocuments();
  return (
    <>
      <PageHeading
        eyebrow="A LITTLE LESS DATA ENTRY"
        title="From marksheet to spreadsheet."
        description="Extract rolls and marks. Check the details. Get on with your day."
      >
        <button className="button secondary" onClick={() => openUpload()}>
          <Icon name="plus" />
          New document
        </button>
      </PageHeading>

      <div className="home-grid">
        <div className="upload-panel">
          <div className="upload-art">
            <Icon name="scan-file" />
            <span className="art-plus">+</span>
          </div>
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
          <div className="eyebrow">THE SHORT VERSION</div>
          <h2>
            Goodbye, copy.{" "}
            <br />
            Goodbye, paste.
          </h2>
          <p>A simple workflow for the marksheets you already have.</p>
          {STEPS.map(([title, text], index) => (
            <div className="workflow-step" key={title}>
              <span className="step-number">0{index + 1}</span>
              <div>
                <h3>{title}</h3>
                <p>{text}</p>
              </div>
            </div>
          ))}
          <div className="intro-note">
            <Icon name="check-circle" />
            Reviews save automatically as you work.
          </div>
        </div>
      </div>

      <DocumentTable />
    </>
  );
}
