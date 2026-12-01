import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronDown,
  Flag,
  Focus,
  X,
} from 'lucide-react';
import { useEditor } from '../store';
import {
  CAR_LESSON,
  useCarTutorial,
  startCarTutorial,
  buildCarTutorialStep,
  carTutorialCheckpoint,
  advanceCarTutorial,
  observeCarTutorial,
  saveCarTutorialPrefab,
  revealCarTutorialTarget,
  focusCarTutorial,
} from '../carTutorial';
import { play } from '../simulation';
import { projectAction } from '../projects';

const exactButton = (label: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('button')].find(
    (button) => button.textContent?.trim() === label || button.getAttribute('aria-label') === label,
  );

export function CarTutorial() {
  const t = useCarTutorial();
  const editor = useEditor();
  const introRef = useRef<HTMLDivElement>(null);
  const ids = t.ids;
  const workshopOpen = !!ids && editor.scene.nodes.some((n) => n.id === ids.root);
  const complete = carTutorialCheckpoint();
  const lesson = CAR_LESSON[t.step];
  useEffect(() => {
    observeCarTutorial();
  }, [editor.frame, editor.status, t.step, t.intro]);
  useEffect(() => {
    if (t.visible && t.intro) introRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
  }, [t.visible, t.intro]);
  useEffect(() => {
    if (!t.visible || t.intro || t.minimized || t.graduated || !workshopOpen) return;
    if (t.step === 6) revealCarTutorialTarget();
    const elements: HTMLElement[] = [];
    const highlight = (element: HTMLElement | null | undefined) => {
      if (element) {
        element.setAttribute('data-car-tutorial-focus', 'true');
        elements.push(element);
      }
    };
    if (t.step <= 5) highlight(document.querySelector<HTMLElement>('.explorer'));
    if (t.step === 6) {
      highlight(document.querySelector<HTMLElement>('.inspector'));
    }
    if (t.step === 7)
      highlight(exactButton(editor.status === 'running' ? 'Pause simulation' : 'Run simulation'));
    if (t.step === 8) highlight(exactButton('Forward'));
    if (t.step === 9) {
      highlight(exactButton('Left'));
      highlight(exactButton('Right'));
    }
    if (t.step === 10) highlight(document.querySelector<HTMLElement>('.asset-browser'));
    if (t.step === 11) highlight(exactButton('Save project'));
    return () => elements.forEach((e) => e.removeAttribute('data-car-tutorial-focus'));
  }, [t.visible, t.intro, t.minimized, t.graduated, t.step, workshopOpen, editor.status]);
  if (!t.visible) return null;
  const close = () => useCarTutorial.setState({ visible: false });
  if (t.intro)
    return createPortal(
      <div className="car-tutorial-backdrop">
        <div
          ref={introRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="car-tutorial-intro-title"
          className="car-tutorial-intro"
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === 'Escape') close();
            if (event.key === 'Tab') {
              const buttons = [
                ...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'),
              ];
              const first = buttons[0],
                last = buttons.at(-1);
              if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last?.focus();
              } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first?.focus();
              }
            }
          }}
        >
          <button className="tutorial-close" aria-label="Close car tutorial" onClick={close}>
            <X size={18} />
          </button>
          <div className="tutorial-icon">
            <BookOpen size={27} />
          </div>
          <span className="tutorial-kicker">COMET LEARN · FIRST ROBOT</span>
          <h1 id="car-tutorial-intro-title">Build your first car bot.</h1>
          <p>
            Turn a box, four wheels and a few connections into a car you can actually drive in
            simulation.
          </p>
          <div className="tutorial-intro-grid">
            <span>
              <strong>01</strong>Build the parts
            </span>
            <span>
              <strong>02</strong>Connect & customize
            </span>
            <span>
              <strong>03</strong>Drive & save
            </span>
          </div>
          <p className="tutorial-intro-detail">
            12 checkpoints · about 6–10 minutes · no code or hardware required
          </p>
          <div className="tutorial-warning">
            Starting opens a new workshop and replaces the current workspace. Save any work you want
            to keep first. Unsaved changes require confirmation.
          </div>
          <div className="tutorial-intro-actions">
            <button
              className="tutorial-primary"
              disabled={t.busy || editor.status === 'compiling'}
              onClick={() => void startCarTutorial()}
            >
              {t.busy ? 'Opening workshop…' : 'Start car bot lesson'}
              <ArrowRight size={16} />
            </button>
            {workshopOpen && (
              <button onClick={() => useCarTutorial.setState({ intro: false })}>
                Resume current lesson
              </button>
            )}
            <button onClick={close}>Not now</button>
          </div>
        </div>
      </div>,
      document.body,
    );
  if (t.minimized)
    return (
      <button
        className="car-tutorial-pill"
        aria-label="Resume car bot lesson"
        onClick={() => useCarTutorial.setState({ minimized: false })}
      >
        <BookOpen size={15} />
        {t.graduated ? 'Car bot lesson complete' : `Car bot · ${t.step + 1}/${CAR_LESSON.length}`}
        <ArrowRight size={14} />
      </button>
    );
  return (
    <aside
      className="car-tutorial-panel"
      aria-label="Car bot lesson"
      onKeyDown={(e) => e.stopPropagation()}
    >
      <header>
        <span>
          <BookOpen size={15} />
          COMET LEARN
        </span>
        <div>
          <button
            aria-label="Frame lesson car"
            title="Bring the whole car into view"
            onClick={focusCarTutorial}
          >
            <Focus size={15} />
          </button>
          <button
            aria-label="Minimize car lesson"
            onClick={() => useCarTutorial.setState({ minimized: true })}
          >
            <ChevronDown size={15} />
          </button>
          <button aria-label="Close car lesson and keep project" onClick={close}>
            <X size={15} />
          </button>
        </div>
      </header>
      {!workshopOpen ? (
        <div className="tutorial-content">
          <h2>Workshop changed</h2>
          <p>The lesson car is not in this project. Your current work has not been changed.</p>
          <button
            className="tutorial-primary"
            onClick={() => useCarTutorial.setState({ intro: true })}
          >
            Open a new workshop
          </button>
        </div>
      ) : t.graduated ? (
        <div className="tutorial-content tutorial-graduated">
          <div className="tutorial-icon">
            <Flag size={25} />
          </div>
          <span className="tutorial-kicker">LESSON COMPLETE</span>
          <h2>Your car bot is ready.</h2>
          <p>
            You built real bodies, connected physical joints and logical ports, drove the car, and
            saved a reusable robot.
          </p>
          <ul>
            <li>Try changing wheel size or friction.</li>
            <li>Add a distance sensor from Robotics modules.</li>
            <li>Export the car assembly to reuse it in another project.</li>
          </ul>
          <button className="tutorial-primary" onClick={close}>
            Keep building
            <ArrowRight size={15} />
          </button>
        </div>
      ) : (
        <>
          <div
            className="tutorial-progress"
            aria-label={`Lesson progress: step ${t.step + 1} of ${CAR_LESSON.length}`}
          >
            {CAR_LESSON.map((step, i) => (
              <span
                key={step.title}
                className={i < t.step ? 'done' : i === t.step ? 'current' : ''}
              />
            ))}
          </div>
          <div className="tutorial-content">
            <span className="tutorial-kicker">
              STEP {t.step + 1} OF {CAR_LESSON.length} · {lesson.eyebrow}
            </span>
            <h2>{lesson.title}</h2>
            <p>{lesson.body}</p>
            <div className={`tutorial-task ${complete ? 'checked' : ''}`} role="status">
              <span>{complete ? <Check size={16} /> : <span className="tutorial-task-dot" />}</span>
              <div>
                <strong>{complete ? 'Checkpoint complete' : 'Your checkpoint'}</strong>
                <p>{lesson.task}</p>
              </div>
            </div>
            <p className="tutorial-tip">{lesson.tip}</p>
            {'action' in lesson && (
              <button
                className="tutorial-primary"
                disabled={complete || editor.status !== 'editing'}
                onClick={buildCarTutorialStep}
              >
                {complete ? 'Parts are in place' : lesson.action}
                <ArrowRight size={14} />
              </button>
            )}
            {[3, 4, 5, 6].includes(t.step) && (
              <button className="tutorial-secondary" onClick={revealCarTutorialTarget}>
                {t.step === 6 ? 'Show chassis mass field' : 'Inspect this connection'}
              </button>
            )}
            {t.step === 7 && (
              <button
                className="tutorial-primary"
                disabled={editor.status === 'compiling' || complete}
                onClick={() => void play()}
              >
                {editor.status === 'compiling' ? 'Compiling…' : 'Compile & run car'}
                <ArrowRight size={14} />
              </button>
            )}
            {[8, 9].includes(t.step) && editor.status !== 'running' && (
              <button
                className="tutorial-secondary"
                disabled={editor.status === 'compiling'}
                onClick={() => void play()}
              >
                Resume car simulation
              </button>
            )}
            {t.step === 10 && (
              <button
                className="tutorial-primary"
                disabled={editor.status === 'compiling' || complete}
                onClick={() => void saveCarTutorialPrefab()}
              >
                Stop & save car prefab
                <ArrowRight size={14} />
              </button>
            )}
            {t.step === 11 && (
              <button
                className="tutorial-primary"
                disabled={complete}
                onClick={() => void projectAction('save')}
              >
                Save car project
                <ArrowRight size={14} />
              </button>
            )}
            {editor.error && (
              <p className="tutorial-troubleshooting">
                The studio reported an error. Check the error banner above. If a part was undone or
                removed, go Back and add it again.
              </p>
            )}
          </div>
          <footer>
            <button
              disabled={t.step === 0}
              onClick={() => useCarTutorial.setState({ step: Math.max(0, t.step - 1) })}
            >
              <ChevronLeft size={14} />
              Back
            </button>
            <button className="tutorial-primary" disabled={!complete} onClick={advanceCarTutorial}>
              {t.step === CAR_LESSON.length - 1 ? 'Finish lesson' : 'Next'}
              <ArrowRight size={14} />
            </button>
          </footer>
          <div className="tutorial-footer-note">
            Back reviews the lesson; it does not undo your work.{' '}
            <button onClick={() => useCarTutorial.setState({ intro: true })}>Restart</button>
          </div>
        </>
      )}
    </aside>
  );
}
