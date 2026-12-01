import { useRef, useState } from "react";
import { useBlocker } from "react-router-dom";
import { BlogAdminPanel, type BlogAdminPanelHandle, type BlogAdminPanelProps } from "./BlogAdminPanel";
import "./blog-editor.css";

export function BlogAdminRouteGuard(props: BlogAdminPanelProps) {
  const panel = useRef<BlogAdminPanelHandle>(null);
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState("");
  const blocker = useBlocker(() => panel.current ? !panel.current.canClose() : false);

  return (
    <>
      <div inert={blocker.state === "blocked"}>
        <BlogAdminPanel {...props} ref={panel} />
      </div>
      {blocker.state === "blocked" && (
        <div className="blog-navigation-guard" role="dialog" aria-modal="true" aria-labelledby="blog-navigation-title" onKeyDown={(event) => {
          if (event.key === "Escape" && !waiting) {
            event.preventDefault();
            setError("");
            blocker.reset();
          } else if (event.key === "Tab") {
            const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
            if (buttons.length === 0) {
              event.preventDefault();
              return;
            }
            const index = buttons.findIndex((button) => button === document.activeElement);
            if ((event.shiftKey && index <= 0) || (!event.shiftKey && (index < 0 || index === buttons.length - 1))) {
              event.preventDefault();
              buttons[event.shiftKey ? buttons.length - 1 : 0].focus();
            }
          }
        }}>
          <div className="blog-navigation-guard__content">
            <h2 id="blog-navigation-title">{props.labels.leaveTitle}</h2>
            <p>{props.labels.leaveDescription}</p>
            {error && <p role="alert">{error}</p>}
            <button type="button" autoFocus disabled={waiting} onClick={() => { setError(""); blocker.reset(); }}>{props.labels.stay}</button>
            <button type="button" disabled={waiting} onClick={() => {
              setWaiting(true);
              setError("");
              void (async () => {
                try {
                  if (await panel.current?.flush() && panel.current?.canClose()) blocker.proceed();
                  else setError(props.labels.unableToLeave);
                } catch (reason) {
                  setError(reason instanceof Error && reason.message ? reason.message : props.labels.unableToLeave);
                } finally {
                  setWaiting(false);
                }
              })();
            }}>{props.labels.saveAndLeave}</button>
          </div>
        </div>
      )}
    </>
  );
}
