import { useState } from "react";
import { motion } from "motion/react";
import { Link, useNavigate } from "react-router";
import BorderBeam from "../components/fx/BorderBeam.jsx";
import PointField from "../components/fx/PointField.jsx";
import { followPointer } from "../components/fx/spotlight.js";
import WordReveal from "../components/fx/WordReveal.jsx";
import Icon from "../components/Icon.jsx";
import PageHeading from "../components/PageHeading.jsx";
import SemesterDialog from "../components/SemesterDialog.jsx";
import TransformationVisual from "../components/TransformationVisual.jsx";
import { useSemesters } from "../context/semesters.js";
import { plural, semesterTitle } from "../utils/format.js";

const STEPS = ["Add students and courses", "Upload and check marksheets", "Download the results"];

function Introduction({ onCreate }) {
  return (
    <motion.div
      className="home-grid"
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
    >
      <div className="upload-panel spotlight" onPointerMove={followPointer}>
        <PointField
          shape="sheet"
          scan
          count={620}
          area={{ top: 0.08, right: 0.12, bottom: 0.32, left: 0.12 }}
        />
        <BorderBeam duration={12} />
        <div className="upload-art">
          <Icon name="folder" />
          <span className="art-plus">+</span>
        </div>
        <span className="small-pill">START WITH A SEMESTER</span>
        <h2>Create your first semester</h2>
        <p>
          You need its student list:
          <br />
          class roll, exam roll and name.
        </p>
        <button className="button primary" onClick={onCreate}>
          <Icon name="plus" />
          New semester
        </button>
        <div className="upload-privacy">
          <Icon name="shield" />
          Marks are read on our own server, never sent to a cloud service.
        </div>
      </div>

      <div className="intro-panel">
        <div className="eyebrow">A LITTLE MAGIC, A LOT OF CONTROL</div>
        <h2>
          <WordReveal text="From marksheets to CGPA." />
        </h2>
        <p>Every tutorial, examiner and lab sheet of a semester, in one result workbook.</p>
        <TransformationVisual />
        <div className="hero-steps">
          {STEPS.map((title, index) => (
            <div className="workflow-step" key={title}>
              <span className="step-number">0{index + 1}</span>
              <div>
                <h3>{title}</h3>
              </div>
            </div>
          ))}
        </div>
      </div>
    </motion.div>
  );
}

export default function SemestersPage() {
  const { semesters, loading, error, refresh } = useSemesters();
  const navigate = useNavigate();
  const [adding, setAdding] = useState(false);
  const empty = !loading && !error && !semesters.length;

  return (
    <>
      <PageHeading
        eyebrow="YOUR WORKSPACE"
        title="Semesters"
        description="Each semester holds its students, its courses and their marksheets."
      >
        <button className="button primary" onClick={() => setAdding(true)}>
          <Icon name="plus" />
          New semester
        </button>
      </PageHeading>
      {error && (
        <p className="form-error" role="alert">
          {error}{" "}
          <button className="text-button" onClick={refresh}>
            Try again
          </button>
        </p>
      )}
      {loading && <p role="status">Loading semesters…</p>}
      {empty && <Introduction onCreate={() => setAdding(true)} />}
      <div className="card-grid">
        {semesters.map((semester, index) => (
          <motion.div
            key={semester.id}
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: Math.min(index * 0.05, 0.3), duration: 0.3 }}
          >
            <Link className="semester-card" to={`/semesters/${semester.id}`}>
              <span className="eyebrow">
                BATCH {semester.batch} · {semester.exam_year}
              </span>
              <h2>{semesterTitle(semester)}</h2>
              <p>
                {plural(semester.student_count, "student")} ·{" "}
                {plural(semester.courses.length, "course")}
              </p>
              <p className="course-codes">
                {semester.courses.map(({ code }) => code).join(" · ") || "No courses yet"}
              </p>
            </Link>
          </motion.div>
        ))}
      </div>
      {adding && (
        <SemesterDialog
          onClose={() => setAdding(false)}
          onSaved={(semester) => {
            refresh();
            navigate(`/semesters/${semester.id}`);
          }}
        />
      )}
    </>
  );
}
