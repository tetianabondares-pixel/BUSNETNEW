import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Pencil, Trash2, UserPlus } from "lucide-react";
import { supabase } from "@/lib/supabase";

type SavedPassenger = {
  id: string;
  first_name: string;
  last_name: string;
  birth_date: string | null;
};

type Draft = { id: string | null; firstName: string; lastName: string; birthDate: string; consent: boolean };

const emptyDraft: Draft = { id: null, firstName: "", lastName: "", birthDate: "", consent: false };

export function PassengersSection() {
  const { t } = useTranslation();
  const [items, setItems] = useState<SavedPassenger[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error: loadError } = await supabase
      .from("saved_passengers")
      .select("id,first_name,last_name,birth_date")
      .order("created_at", { ascending: true });
    if (loadError) setError(t("account.passengers.loadError"));
    else setItems((data ?? []) as SavedPassenger[]);
    setLoading(false);
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft) return;
    setSaving(true);
    setError("");
    try {
      const values = {
        first_name: draft.firstName.trim(),
        last_name: draft.lastName.trim(),
        birth_date: draft.birthDate || null,
      };
      if (draft.id) {
        const { error: updateError } = await supabase
          .from("saved_passengers")
          .update({ ...values, updated_at: new Date().toISOString() })
          .eq("id", draft.id);
        if (updateError) throw updateError;
      } else {
        const { data: userData, error: userError } = await supabase.auth.getUser();
        if (userError || !userData.user) throw userError ?? new Error("AUTH_REQUIRED");
        const { error: insertError } = await supabase
          .from("saved_passengers")
          .insert({ ...values, user_id: userData.user.id, consent_at: new Date().toISOString() });
        if (insertError) throw insertError;
      }
      setDraft(null);
      await load();
    } catch {
      setError(t("account.passengers.saveError"));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (item: SavedPassenger) => {
    if (!window.confirm(t("account.passengers.confirmDelete", { name: `${item.first_name} ${item.last_name}` }))) return;
    setError("");
    const { error: deleteError } = await supabase.from("saved_passengers").delete().eq("id", item.id);
    if (deleteError) setError(t("account.passengers.deleteError"));
    else await load();
  };

  return (
    <div className="passenger-account__stack">
      <p className="passenger-account__muted">{t("account.passengers.intro")}</p>
      {error && <p className="passenger-account__form-error" role="alert">{error}</p>}
      {loading && <p className="passenger-account__message">{t("account.loading")}</p>}
      {!loading && items.length === 0 && !draft && (
        <div className="passenger-account__empty">
          <h2>{t("account.passengers.emptyTitle")}</h2>
          <p>{t("account.passengers.emptyDescription")}</p>
        </div>
      )}
      {items.map((item) => (
        <article className="passenger-account__booking passenger-account__row" key={item.id}>
          <div>
            <h3>{item.first_name} {item.last_name}</h3>
            {item.birth_date && (
              <p className="passenger-account__muted">
                {t("account.passengers.birthDate")}: {item.birth_date.split("-").reverse().join(".")}
              </p>
            )}
          </div>
          <div className="passenger-account__row-actions">
            <button
              aria-label={t("account.passengers.edit")}
              className="passenger-account__icon-button"
              onClick={() => setDraft({
                id: item.id,
                firstName: item.first_name,
                lastName: item.last_name,
                birthDate: item.birth_date ?? "",
                consent: true,
              })}
              type="button"
            >
              <Pencil aria-hidden="true" size={16} />
            </button>
            <button
              aria-label={t("account.passengers.delete")}
              className="passenger-account__icon-button"
              onClick={() => void remove(item)}
              type="button"
            >
              <Trash2 aria-hidden="true" size={16} />
            </button>
          </div>
        </article>
      ))}
      {draft ? (
        <form className="passenger-account__profile-form" onSubmit={save}>
          <label>
            {t("account.passengers.firstName")}
            <input
              maxLength={80}
              onChange={(event) => setDraft({ ...draft, firstName: event.target.value })}
              required
              value={draft.firstName}
            />
          </label>
          <label>
            {t("account.passengers.lastName")}
            <input
              maxLength={80}
              onChange={(event) => setDraft({ ...draft, lastName: event.target.value })}
              required
              value={draft.lastName}
            />
          </label>
          <label>
            {t("account.passengers.birthDate")}
            <input
              max={new Date().toISOString().slice(0, 10)}
              onChange={(event) => setDraft({ ...draft, birthDate: event.target.value })}
              type="date"
              value={draft.birthDate}
            />
          </label>
          {!draft.id && (
            <label className="passenger-account__checkbox">
              <input
                checked={draft.consent}
                onChange={(event) => setDraft({ ...draft, consent: event.target.checked })}
                required
                type="checkbox"
              />
              <span>{t("account.passengers.consent")}</span>
            </label>
          )}
          <p className="passenger-account__muted">{t("account.passengers.noDocuments")}</p>
          <div className="passenger-account__modal-actions">
            <button className="passenger-account__secondary-button" onClick={() => setDraft(null)} type="button">
              {t("account.passengers.cancel")}
            </button>
            <button className="passenger-account__primary-button" disabled={saving} type="submit">
              {t(saving ? "account.profile.saving" : "account.passengers.save")}
            </button>
          </div>
        </form>
      ) : (
        <button
          className="passenger-account__secondary-button passenger-account__add"
          onClick={() => setDraft(emptyDraft)}
          type="button"
        >
          <UserPlus aria-hidden="true" size={17} />
          {t("account.passengers.add")}
        </button>
      )}
    </div>
  );
}
