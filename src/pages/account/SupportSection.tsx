import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { supabase } from "@/lib/supabase";

export type SupportBookingOption = { id: string; bookingNumber: string };

type SupportRequest = {
  id: string;
  topic: string;
  message: string;
  status: "new" | "in_progress" | "resolved";
  created_at: string;
  booking_id: string | null;
};

const topics = ["question", "error", "trip_info", "cancellation", "other"] as const;

export function SupportSection({
  bookings,
  initialBookingId,
}: {
  bookings: SupportBookingOption[];
  initialBookingId: string;
}) {
  const { t, i18n } = useTranslation();
  const [requests, setRequests] = useState<SupportRequest[]>([]);
  const [topic, setTopic] = useState<(typeof topics)[number]>("question");
  const [bookingId, setBookingId] = useState(initialBookingId);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  useEffect(() => setBookingId(initialBookingId), [initialBookingId]);

  const load = useCallback(async () => {
    const { data } = await supabase
      .from("support_requests")
      .select("id,topic,message,status,created_at,booking_id")
      .order("created_at", { ascending: false })
      .limit(20);
    setRequests((data ?? []) as SupportRequest[]);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSending(true);
    setError("");
    setSent(false);
    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError || !userData.user) throw userError ?? new Error("AUTH_REQUIRED");
      const { error: insertError } = await supabase.from("support_requests").insert({
        user_id: userData.user.id,
        booking_id: bookingId || null,
        topic,
        message: message.trim(),
      });
      if (insertError) throw insertError;
      setMessage("");
      setSent(true);
      await load();
    } catch {
      setError(t("account.support.error"));
    } finally {
      setSending(false);
    }
  };

  const numberOf = (id: string | null) => bookings.find((item) => item.id === id)?.bookingNumber;

  return (
    <div className="passenger-account__stack">
      <p className="passenger-account__muted">{t("account.support.intro")}</p>
      <form className="passenger-account__profile-form" onSubmit={submit}>
        <label>
          {t("account.support.topic")}
          <select onChange={(event) => setTopic(event.target.value as typeof topic)} value={topic}>
            {topics.map((value) => (
              <option key={value} value={value}>{t(`account.support.topics.${value}`)}</option>
            ))}
          </select>
        </label>
        <label>
          {t("account.support.booking")}
          <select onChange={(event) => setBookingId(event.target.value)} value={bookingId}>
            <option value="">{t("account.support.noBooking")}</option>
            {bookings.map((item) => (
              <option key={item.id} value={item.id}>{item.bookingNumber}</option>
            ))}
          </select>
        </label>
        <label>
          {t("account.support.message")}
          <textarea
            maxLength={2000}
            onChange={(event) => setMessage(event.target.value)}
            required
            rows={5}
            value={message}
          />
        </label>
        {error && <p className="passenger-account__form-error" role="alert">{error}</p>}
        {sent && <p className="passenger-account__form-success" role="status">{t("account.support.sent")}</p>}
        <button className="passenger-account__primary-button" disabled={sending} type="submit">
          {t(sending ? "account.cancellation.sending" : "account.support.submit")}
        </button>
      </form>

      {requests.length > 0 && (
        <section>
          <h2 className="passenger-account__section-title">{t("account.support.history")}</h2>
          {requests.map((request) => (
            <article className="passenger-account__booking" key={request.id}>
              <div className="passenger-account__booking-top">
                <div>
                  <p className="passenger-account__booking-number">
                    {new Intl.DateTimeFormat(i18n.resolvedLanguage, { dateStyle: "medium", timeStyle: "short" })
                      .format(new Date(request.created_at))}
                    {numberOf(request.booking_id) && ` · ${numberOf(request.booking_id)}`}
                  </p>
                  <h3>{t(`account.support.topics.${request.topic}`)}</h3>
                </div>
                <span className={`passenger-account__status passenger-account__status--${request.status === "resolved" ? "confirmed" : "pending"}`}>
                  {t(`account.support.status.${request.status}`)}
                </span>
              </div>
              <p className="passenger-account__muted">{request.message}</p>
            </article>
          ))}
        </section>
      )}
    </div>
  );
}
