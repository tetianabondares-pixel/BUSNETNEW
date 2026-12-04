import { useEffect, useRef, useState, type PointerEvent } from "react";
import { ArrowRight, CalendarDays, Check } from "lucide-react";
import { useTranslation } from "react-i18next";
import { contentRecord, contentString, usePublicContent } from "@/lib/public-content";
import "./HowItWorks.css";

interface HowItWorksProps { isDark: boolean; }

const steps = [
  { title: "howItWorks.steps.0.title", description: "howItWorks.steps.0.description" },
  { title: "howItWorks.steps.1.title", description: "howItWorks.steps.1.description" },
  { title: "howItWorks.steps.2.title", description: "howItWorks.steps.2.description" },
] as const;

const qrFinders = [[0, 0], [14, 0], [0, 14]] as const;

function isQrModule(x: number, y: number) {
  for (const [left, top] of qrFinders) {
    const localX = x - left;
    const localY = y - top;
    if (localX >= 0 && localX < 7 && localY >= 0 && localY < 7) {
      return localX === 0 || localX === 6 || localY === 0 || localY === 6 ||
        (localX >= 2 && localX <= 4 && localY >= 2 && localY <= 4);
    }
  }
  return (x * 7 + y * 13 + x * y * 3) % 5 < 2;
}

export function HowItWorks({ isDark }: HowItWorksProps) {
  const { t } = useTranslation();
  const content = usePublicContent("howItWorks");
  const sectionRef = useRef<HTMLElement>(null);
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const section = sectionRef.current;
    if (!section) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      !("IntersectionObserver" in window)) {
      setIsVisible(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setIsVisible(true);
        observer.disconnect();
      }
    }, { threshold: 0.15 });
    observer.observe(section);
    return () => observer.disconnect();
  }, []);

  const focusSearch = () => {
    const input = document.querySelector<HTMLInputElement>("#search-from");
    input?.scrollIntoView({ behavior: "smooth", block: "center" });
    window.setTimeout(() => input?.focus({ preventScroll: true }), 350);
  };

  const updateCardPointer = (event: PointerEvent<HTMLLIElement>) => {
    if (event.pointerType !== "mouse") return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - bounds.left) / bounds.width;
    const y = (event.clientY - bounds.top) / bounds.height;
    event.currentTarget.style.setProperty("--pointer-x", `${x * 100}%`);
    event.currentTarget.style.setProperty("--pointer-y", `${y * 100}%`);
    event.currentTarget.style.setProperty("--tilt-x", `${(0.5 - y) * 4}deg`);
    event.currentTarget.style.setProperty("--tilt-y", `${(x - 0.5) * 4}deg`);
  };

  const resetCardPointer = (event: PointerEvent<HTMLLIElement>) => {
    event.currentTarget.style.removeProperty("--pointer-x");
    event.currentTarget.style.removeProperty("--pointer-y");
    event.currentTarget.style.removeProperty("--tilt-x");
    event.currentTarget.style.removeProperty("--tilt-y");
  };

  const renderVisual = (index: number) => {
    if (index === 0) {
      return (
        <div className="how-it-works__visual how-it-works__visual--route" aria-hidden="true">
          <div className="how-it-works__route-chip">
            <span>{t("howItWorks.visual.routeFrom")}</span><span className="how-it-works__route-arrow">→</span><span>{t("howItWorks.visual.routeTo")}</span>
          </div>
          <div className="how-it-works__date-chip"><CalendarDays size={12} /> {t("howItWorks.visual.date")}</div>
        </div>
      );
    }
    if (index === 1) {
      return (
        <div className="how-it-works__visual how-it-works__visual--trips" aria-hidden="true">
          {[
            { time: "08:30", carrier: "Alfa Bus", price: "₴1 240" },
            { time: "09:15", carrier: "EuroClub", price: "₴1 080", best: true },
            { time: "10:00", carrier: "KLR Bus", price: "₴1 390" },
          ].map((trip) => (
            <div className={`how-it-works__trip${trip.best ? " how-it-works__trip--best" : ""}`} key={trip.carrier}>
              <span className="how-it-works__trip-time">{trip.time}</span>
              <span className="how-it-works__trip-carrier">
                <span>{trip.carrier}</span>
                {trip.best && <em className="how-it-works__best-label">{t("howItWorks.visual.bestPrice")}</em>}
              </span>
              <strong>{trip.price}</strong>
            </div>
          ))}
        </div>
      );
    }
    return (
      <div className="how-it-works__visual how-it-works__visual--ticket" aria-hidden="true">
        <div className="how-it-works__phone">
          <div className="how-it-works__ticket">
            <div className="how-it-works__ticket-heading">
              <span>BUSNET</span>
              <span>{t("howItWorks.visual.ticketLabel")}</span>
            </div>
            <div className="how-it-works__ticket-route">
              <strong>{t("howItWorks.visual.routeFrom")}</strong>
              <span aria-hidden="true">→</span>
              <strong>{t("howItWorks.visual.routeTo")}</strong>
            </div>
            <div className="how-it-works__ticket-details">
              <span>{t("howItWorks.visual.date")}</span>
              <span>{t("howItWorks.visual.seat")}</span>
            </div>
            <div className="how-it-works__ticket-bottom">
              <svg className="how-it-works__qr" viewBox="0 0 23 23">
                {Array.from({ length: 21 }, (_, y) =>
                  Array.from({ length: 21 }, (_, x) =>
                    isQrModule(x, y)
                      ? <rect key={`${x}-${y}`} x={x + 1} y={y + 1} width="1" height="1" />
                      : null,
                  ),
                )}
              </svg>
              <span>{t("howItWorks.visual.ticketNumber")}</span>
            </div>
          </div>
          <span className="how-it-works__ticket-check"><Check size={17} strokeWidth={3} /></span>
        </div>
      </div>
    );
  };

  return (
    <section aria-labelledby="how-it-works-title" className="how-it-works"
      data-theme={isDark ? "dark" : "light"} data-visible={isVisible}
      id="how-it-works" ref={sectionRef}>
      <div className="how-it-works__mesh how-it-works__mesh--one" aria-hidden="true" />
      <div className="how-it-works__mesh how-it-works__mesh--two" aria-hidden="true" />
      <div className="how-it-works__content">
        <h2 className="how-it-works__title" id="how-it-works-title">
          {contentString(content, "title", t("howItWorks.title"))}
          {" "}<span>{t("howItWorks.titleAccent")}</span>
        </h2>
        <p className="how-it-works__subtitle">{contentString(content, "subtitle", t("howItWorks.subtitle"))}</p>
        <ol className="how-it-works__steps">
          {steps.map(({ title, description }, index) => {
            const stepContent = Array.isArray(content?.steps)
              ? contentRecord(content.steps[index])
              : null;
            return (
            <li className="how-it-works__step" key={title}
              onPointerMove={updateCardPointer} onPointerLeave={resetCardPointer}>
              <span className="how-it-works__marker" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
              {renderVisual(index)}
              <h3 className="how-it-works__step-title">{contentString(stepContent, "title", t(title))}</h3>
              <p className="how-it-works__description">{contentString(stepContent, "description", t(description))}</p>
              <span className="how-it-works__step-accent" aria-hidden="true" />
            </li>
            );
          })}
        </ol>
        <button className="how-it-works__cta" onClick={focusSearch} type="button">
          <span>{t("howItWorks.findTickets")}</span>
          <ArrowRight size={18} aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}
