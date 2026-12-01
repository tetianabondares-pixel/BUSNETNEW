(() => {
  const panels = document.querySelectorAll("[data-blog-feedback]");
  if (panels.length === 0) return;

  if (!document.querySelector('link[href="/blog-feedback.css"]')) {
    const stylesheet = document.createElement("link");
    stylesheet.rel = "stylesheet";
    stylesheet.href = "/blog-feedback.css";
    document.head.append(stylesheet);
  }

  for (const panel of panels) {
    const choices = panel.querySelector("[data-feedback-choices]");
    const form = panel.querySelector("[data-feedback-form]");
    const comment = panel.querySelector("[data-feedback-comment]");
    const status = panel.querySelector("[data-feedback-status]");
    const buttons = panel.querySelectorAll("button");

    const submitFeedback = async (helpful, reason = null, feedbackComment = null) => {
      for (const button of buttons) button.disabled = true;
      status.textContent = status.dataset.feedbackSending;
      status.dataset.state = "";
      status.setAttribute("role", "status");
      status.setAttribute("aria-live", "polite");

      try {
        const response = await fetch("/api/blog-feedback", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            locale: panel.dataset.feedbackLocale,
            slug: panel.dataset.feedbackSlug,
            helpful,
            reason,
            comment: feedbackComment,
          }),
        });
        if (!response.ok) throw new Error("Feedback request failed");
        choices.hidden = true;
        form.hidden = true;
        status.textContent = status.dataset.feedbackSuccess;
        status.dataset.state = "success";
      } catch {
        status.textContent = status.dataset.feedbackError;
        status.setAttribute("role", "alert");
        status.setAttribute("aria-live", "assertive");
      } finally {
        for (const button of buttons) button.disabled = false;
      }
    };

    panel.querySelectorAll("[data-feedback-value]").forEach((button) => {
      button.addEventListener("click", () => {
        if (button.dataset.feedbackValue === "true") {
          void submitFeedback(true);
          return;
        }
        form.hidden = false;
        form.querySelector('input[name="feedback-reason"]').focus();
      });
    });

    panel.querySelector("[data-feedback-back]").addEventListener("click", () => {
      form.reset();
      form.hidden = true;
    });

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const reason = new FormData(form).get("feedback-reason");
      if (typeof reason !== "string") {
        form.reportValidity();
        return;
      }
      void submitFeedback(false, reason, comment.value.trim() || null);
    });
  }
})();
