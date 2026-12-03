import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { supabase } from "@/lib/supabase";

export function SecuritySection() {
  const { t } = useTranslation();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [passwordState, setPasswordState] = useState<"idle" | "saving" | "saved" | "error" | "mismatch">("idle");
  const [deletionOpen, setDeletionOpen] = useState(false);
  const [deletionState, setDeletionState] = useState<"idle" | "sending" | "error">("idle");

  useEffect(() => {
    void supabase
      .from("account_deletion_requests")
      .select("id")
      .in("status", ["new", "in_progress"])
      .limit(1)
      .then(({ data }) => setDeletionOpen(Boolean(data?.length)));
  }, []);

  const changePassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (password !== confirm) {
      setPasswordState("mismatch");
      return;
    }
    setPasswordState("saving");
    const { error } = await supabase.auth.updateUser({ password });
    if (error) {
      setPasswordState("error");
      return;
    }
    setPassword("");
    setConfirm("");
    setPasswordState("saved");
  };

  const requestDeletion = async () => {
    if (!window.confirm(t("account.security.deleteConfirm"))) return;
    setDeletionState("sending");
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) {
      setDeletionState("error");
      return;
    }
    const { error } = await supabase
      .from("account_deletion_requests")
      .insert({ user_id: userData.user.id });
    if (error && error.code !== "23505") {
      setDeletionState("error");
      return;
    }
    setDeletionState("idle");
    setDeletionOpen(true);
  };

  return (
    <>
      <form className="passenger-account__profile-form passenger-account__subsection" onSubmit={changePassword}>
        <h2 className="passenger-account__section-title">{t("account.security.passwordTitle")}</h2>
        <label>
          {t("account.security.newPassword")}
          <input
            autoComplete="new-password"
            minLength={8}
            onChange={(event) => setPassword(event.target.value)}
            required
            type="password"
            value={password}
          />
        </label>
        <label>
          {t("account.security.confirmPassword")}
          <input
            autoComplete="new-password"
            minLength={8}
            onChange={(event) => setConfirm(event.target.value)}
            required
            type="password"
            value={confirm}
          />
        </label>
        {(passwordState === "error" || passwordState === "mismatch") && (
          <p className="passenger-account__form-error" role="alert">
            {t(passwordState === "mismatch" ? "account.security.mismatch" : "account.security.passwordError")}
          </p>
        )}
        {passwordState === "saved" && (
          <p className="passenger-account__form-success" role="status">{t("account.security.passwordSaved")}</p>
        )}
        <button className="passenger-account__primary-button" disabled={passwordState === "saving"} type="submit">
          {t("account.security.changePassword")}
        </button>
      </form>

      <section className="passenger-account__profile-form passenger-account__subsection passenger-account__danger">
        <h2 className="passenger-account__section-title">{t("account.security.deleteTitle")}</h2>
        <p className="passenger-account__muted">{t("account.security.deleteDescription")}</p>
        {deletionOpen ? (
          <p className="passenger-account__request-note" role="status">{t("account.security.deleteRequested")}</p>
        ) : (
          <button
            className="passenger-account__secondary-button"
            disabled={deletionState === "sending"}
            onClick={() => void requestDeletion()}
            type="button"
          >
            {t("account.security.deleteRequest")}
          </button>
        )}
        {deletionState === "error" && (
          <p className="passenger-account__form-error" role="alert">{t("account.security.deleteError")}</p>
        )}
      </section>
    </>
  );
}
