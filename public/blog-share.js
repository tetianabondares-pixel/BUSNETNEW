(() => {
  const channels = new Set(["native", "facebook", "telegram", "whatsapp"]);

  const recordEvent = async (panel, action, channel) => {
    try {
      const response = await fetch("/api/blog-share", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          locale: panel.dataset.shareLocale,
          slug: panel.dataset.shareSlug,
          action,
          channel,
        }),
        keepalive: true,
      });
      if (!response.ok) throw new Error(`Share analytics returned HTTP ${response.status}`);
    } catch (error) {
      console.error("Could not record blog share event", error);
    }
  };

  const copyText = async (value) => {
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(value);
        return;
      } catch {
        // Continue to the selection-based fallback when clipboard permission is unavailable.
      }
    }

    const field = document.createElement("textarea");
    field.value = value;
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.opacity = "0";
    document.body.append(field);
    field.select();
    let copied = false;
    try {
      copied = document.execCommand("copy");
    } finally {
      field.remove();
    }
    if (!copied) throw new Error("Clipboard unavailable");
  };

  const loadStyles = () => {
    if (document.querySelector('link[href="/blog-share.css"]')) return;
    const stylesheet = document.createElement("link");
    stylesheet.rel = "stylesheet";
    stylesheet.href = "/blog-share.css";
    document.head.append(stylesheet);
  };

  const panels = document.querySelectorAll("[data-blog-share]");
  if (panels.length === 0) return;
  loadStyles();

  const currentUrl = new URL(document.URL);
  const source = currentUrl.searchParams.get("utm_source");
  if (currentUrl.searchParams.get("utm_campaign") === "blog_share"
      && currentUrl.searchParams.get("utm_medium") === "social"
      && channels.has(source)) {
    void recordEvent(panels[0], "share_visit", source);
  }

  for (const panel of panels) {
    const status = panel.querySelector("[data-share-status]");
    const nativeShareButton = panel.querySelector("[data-share-native]");
    const manualField = panel.querySelector("[data-share-manual-url]");
    const announce = (message, failed = false, success = false) => {
      status.textContent = message;
      status.dataset.state = success ? "success" : "";
      status.setAttribute("role", failed ? "alert" : "status");
      status.setAttribute("aria-live", failed ? "assertive" : "polite");
    };
    const copyLink = async (button) => {
      button.disabled = true;
      announce("");
      try {
        await copyText(button.dataset.shareUrl);
        announce(status.dataset.copySuccess, false, true);
        void recordEvent(panel, "copy_link", "copy");
      } catch {
        manualField.hidden = false;
        manualField.focus();
        manualField.select();
        announce(status.dataset.copyFailure, true);
      } finally {
        button.disabled = false;
      }
    };

    nativeShareButton.hidden = false;
    nativeShareButton.addEventListener("click", async () => {
      void recordEvent(panel, "share_click", "native");
      nativeShareButton.disabled = true;
      announce("");
      try {
        if (typeof navigator.share !== "function") {
          await copyLink(nativeShareButton);
          return;
        }
        await navigator.share({
          title: nativeShareButton.dataset.shareTitle,
          text: nativeShareButton.dataset.shareText,
          url: nativeShareButton.dataset.shareTrackedUrl,
        });
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
        await copyLink(nativeShareButton);
      } finally {
        nativeShareButton.disabled = false;
      }
    });

    for (const link of panel.querySelectorAll("[data-share-platform]")) {
      link.addEventListener("click", () => {
        void recordEvent(panel, "share_click", link.dataset.sharePlatform);
      });
    }

    panel.querySelector("[data-share-copy]").addEventListener("click", async (event) => {
      await copyLink(event.currentTarget);
    });
  }
})();
