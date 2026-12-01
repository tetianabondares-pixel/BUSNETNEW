import { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useTheme } from "@/theme";
import "./LegalPolicyPage.css";

type PolicyKind = "privacy" | "cookies";
type Locale = "uk" | "en" | "it";

interface PolicySection {
  title: string;
  paragraphs: string[];
}

interface PolicyCopy {
  title: string;
  description: string;
  draftNotice: string;
  intro: string;
  settingsLabel: string;
  privacyLink: string;
  cookiesLink: string;
  sections: PolicySection[];
}

const POLICY_COPY: Record<Locale, Record<PolicyKind, PolicyCopy>> = {
  uk: {
    privacy: {
      title: "Політика конфіденційності",
      description: "Чернетка повідомлення про обробку персональних даних на BUSNET UA.",
      draftNotice: "ЧЕРНЕТКА. Цей документ не затверджений для публікації: потрібно підтвердити дані оператора, контакти, правові підстави та строки зберігання.",
      intro: "Тут пояснюється, як BUSNET обробляє дані під час користування сайтом, пошуку рейсів і створення бронювання. Це робочий проєкт, а не остаточне юридичне повідомлення.",
      settingsLabel: "Налаштувати cookies",
      privacyLink: "Конфіденційність",
      cookiesLink: "Політика cookies",
      sections: [
        {
          title: "Хто відповідає за дані",
          paragraphs: [
            "Власник підтвердив, що BUSNET працює під його/її Partita IVA. До публікації потрібно перевірити офіційну назву оператора, публічний контакт для запитів щодо приватності та які саме реквізити мають бути відкритими. Особисті номери документів, підпис, банківські реквізити й приватну адресу не додавати, якщо фахівець не підтвердить, що конкретне поле обов’язкове.",
          ],
        },
        {
          title: "Які дані обробляються",
          paragraphs: [
            "Для пошуку рейсів і бронювання можуть оброблятися контактні та поїздкові дані, які пасажир вводить у форму, а також інформація, потрібна для виконання бронювання.",
            "За згодою на аналітику система може обробляти псевдонімізований ідентифікатор сесії, назву події, адресу сторінки, ідентифікатори напрямків, кількість результатів та технічний код помилки. Відстеження не повинно передавати до GA4 ім’я, телефон, email, паспортні дані чи ідентифікатор бронювання.",
          ],
        },
        {
          title: "Мета та правова підстава",
          paragraphs: [
            "Дані бронювання використовуються для обробки запиту пасажира та організації поїздки. Необов’язкова аналітика запускається лише після відповідної згоди. Власник має остаточно підтвердити правові підстави для кожної мети перед публікацією.",
          ],
        },
        {
          title: "Оплата",
          paragraphs: [
            "Наразі BUSNET надає платформу для бронювання квитків і не приймає оплату через сайт та не обробляє платіжні реквізити. Пасажир оплачує поїздку безпосередньо водієві під час посадки. Цей порядок оплати відбувається поза платіжною системою BUSNET.",
          ],
        },
        {
          title: "Сервіси та одержувачі",
          paragraphs: [
            "Дані бронювання можуть передаватися перевізнику в обсязі, необхідному для поїздки. Supabase використовується для зберігання даних BUSNET. Google Tag Manager завантажує налаштовані теги, а GA4 може отримувати дозволені аналітичні події лише після згоди на аналітику. Рекламні інтеграції вмикаються окремо й лише за наявності належної згоди.",
          ],
        },
        {
          title: "Строки зберігання",
          paragraphs: [
            "Для маркетингових записів у технічній документації згадано попередній 30-денний строк, але автоматичне видалення ще не налаштоване. Це не є затвердженим строком. Строки зберігання бронювань і аналітичних даних потрібно визначити та технічно забезпечити до активації відстеження.",
          ],
        },
        {
          title: "Ваші права та запити",
          paragraphs: [
            "Залежно від застосовного законодавства ви можете звернутися щодо доступу, виправлення, видалення або обмеження обробки даних, заперечити проти обробки, відкликати згоду чи подати скаргу до наглядового органу. Контакт для таких запитів має бути підтверджений власником і доданий перед публікацією.",
          ],
        },
        {
          title: "Міжнародна обробка",
          paragraphs: [
            "До остаточного затвердження потрібно перевірити країни обробки та договірні гарантії для Google, Supabase і перевізників, а також описати застосовні гарантії міжнародної передачі даних.",
          ],
        },
      ],
    },
    cookies: {
      title: "Політика cookies",
      description: "Чернетка політики cookies та налаштувань згоди BUSNET UA.",
      draftNotice: "ЧЕРНЕТКА. Перелік cookies і строки їх дії потрібно звірити з опублікованими тегами GTM перед затвердженням.",
      intro: "Сайт використовує обов’язкові технології для своєї роботи. Аналітичні та рекламні технології мають запускатися лише відповідно до вашого вибору та застосовних вимог.",
      settingsLabel: "Відкрити налаштування згоди",
      privacyLink: "Конфіденційність",
      cookiesLink: "Політика cookies",
      sections: [
        {
          title: "Категорії технологій",
          paragraphs: [
            "Обов’язкові технології потрібні для базових функцій сайту та не вимикаються через маркетингові налаштування.",
            "Аналітичні технології, зокрема GA4 через Google Tag Manager, призначені для розуміння використання сайту й мають завантажуватися тільки після згоди на аналітику.",
            "Рекламні технології можуть застосовуватися для вимірювання реклами лише після окремого налаштування та відповідної згоди. Вони не вважаються активними за замовчуванням.",
          ],
        },
        {
          title: "Як працює згода",
          paragraphs: [
            "Ви можете прийняти всі необов’язкові категорії, відхилити їх або налаштувати окремо. Вибір зберігається разом із версією повідомлення про згоду. Ви можете змінити його пізніше кнопкою налаштувань cookies у нижній частині сайту.",
            "У поточній реалізації завантаження Google Tag Manager додатково заблоковане, доки не налаштовані версія згоди та доступні параметри consent endpoint. Тому наявність ID контейнера сама по собі не означає, що відстеження активне.",
          ],
        },
        {
          title: "Назви та строки дії",
          paragraphs: [
            "Точні назви cookies, локальних записів і строки їх дії залежать від фінальної конфігурації GTM та постачальників. Їх потрібно перевірити в режимі попереднього перегляду контейнера й додати до цього документа перед публікацією. Необов’язкові cookies не повинні встановлюватися до згоди.",
          ],
        },
        {
          title: "Зміна вибору",
          paragraphs: [
            "Ви можете відкликати або змінити згоду в будь-який час через «Налаштування cookies» у футері. Відкликання не впливає на законність обробки, що відбулася до відкликання.",
          ],
        },
      ],
    },
  },
  en: {
    privacy: {
      title: "Privacy policy",
      description: "Draft notice about personal data processing on BUSNET UA.",
      draftNotice: "DRAFT. This notice is not approved for publication. The controller details, contact, legal bases, and retention periods must be confirmed.",
      intro: "This page explains how BUSNET processes data when you use the website, search for trips, or create a booking. It is a working draft, not a final legal notice.",
      settingsLabel: "Manage cookies",
      privacyLink: "Privacy policy",
      cookiesLink: "Cookie policy",
      sections: [
        {
          title: "Who is responsible",
          paragraphs: [
            "The owner confirmed that BUSNET operates under their Partita IVA. Before publication, the operator's official business name, public privacy contact, and the exact details that must be disclosed need verification. Do not add personal ID numbers, signatures, bank details, or a private address unless an adviser confirms that a specific field is mandatory.",
          ],
        },
        {
          title: "Data processed",
          paragraphs: [
            "To search for trips and create bookings, BUSNET may process the contact and travel details entered by a passenger and the information needed to handle the booking.",
            "With analytics consent, the system may process a pseudonymous session identifier, event name, page path, route identifiers, result count, and a technical error code. Passenger names, phone numbers, email addresses, passport details, and booking identifiers must not be sent to GA4.",
          ],
        },
        {
          title: "Purposes and legal bases",
          paragraphs: [
            "Booking data is used to handle a passenger's request and arrange travel. Optional analytics runs only after the relevant consent. The owner must confirm the legal basis for each purpose before publication.",
          ],
        },
        {
          title: "Payments",
          paragraphs: [
            "BUSNET currently provides a ticket-booking platform and does not collect payment through the website or process payment details. Passengers pay the driver directly when boarding. This payment takes place outside BUSNET's payment systems.",
          ],
        },
        {
          title: "Services and recipients",
          paragraphs: [
            "Booking information may be shared with a carrier to the extent needed for the trip. Supabase is used to store BUSNET data. Google Tag Manager loads configured tags, and GA4 may receive permitted analytics events only after analytics consent. Advertising integrations are enabled separately and only with the appropriate consent.",
          ],
        },
        {
          title: "Retention",
          paragraphs: [
            "Technical documentation mentions a provisional 30-day period for marketing records, but automated deletion is not configured. This is not an approved retention period. Booking and analytics retention periods must be decided and implemented before tracking is activated.",
          ],
        },
        {
          title: "Your rights and requests",
          paragraphs: [
            "Depending on applicable law, you may request access, correction, erasure, or restriction, object to processing, withdraw consent, or complain to a supervisory authority. The owner must confirm and add a contact for these requests before publication.",
          ],
        },
        {
          title: "International processing",
          paragraphs: [
            "Before approval, the countries where Google, Supabase, and carriers process data, their contractual safeguards, and any safeguards for international transfers must be verified and described.",
          ],
        },
      ],
    },
    cookies: {
      title: "Cookie policy",
      description: "Draft cookie policy and consent settings for BUSNET UA.",
      draftNotice: "DRAFT. The cookie inventory and lifetimes must be checked against the published GTM tags before approval.",
      intro: "The website uses essential technologies to operate. Analytics and advertising technologies should run only according to your choices and applicable requirements.",
      settingsLabel: "Open consent settings",
      privacyLink: "Privacy policy",
      cookiesLink: "Cookie policy",
      sections: [
        {
          title: "Technology categories",
          paragraphs: [
            "Essential technologies are needed for basic website functions and cannot be switched off through marketing settings.",
            "Analytics technologies, including GA4 through Google Tag Manager, are intended to help understand website usage and should load only after analytics consent.",
            "Advertising technologies may be used for ad measurement only after they are separately configured and the relevant consent is obtained. They are not considered active by default.",
          ],
        },
        {
          title: "How consent works",
          paragraphs: [
            "You can accept all optional categories, reject them, or set your choices individually. Your choice is saved with the consent notice version. You can change it later using the cookie settings control in the site footer.",
            "In the current implementation, Google Tag Manager is also blocked until a consent version and the required consent endpoint settings are configured. Having a container ID alone does not mean tracking is active.",
          ],
        },
        {
          title: "Names and lifetimes",
          paragraphs: [
            "Exact cookie names, local storage entries, and lifetimes depend on the final GTM and provider configuration. They must be checked in GTM Preview and added here before publication. Optional cookies must not be set before consent.",
          ],
        },
        {
          title: "Changing your choice",
          paragraphs: [
            "You can withdraw or change consent at any time using “Cookie settings” in the footer. Withdrawal does not affect the lawfulness of processing that took place before it.",
          ],
        },
      ],
    },
  },
  it: {
    privacy: {
      title: "Informativa sulla privacy",
      description: "Bozza dell'informativa sul trattamento dei dati personali su BUSNET UA.",
      draftNotice: "BOZZA. L'informativa non è approvata per la pubblicazione. Occorre confermare titolare, contatto, basi giuridiche e tempi di conservazione.",
      intro: "Questa pagina spiega come BUSNET tratta i dati quando utilizzi il sito, cerchi viaggi o crei una prenotazione. È una bozza di lavoro, non un'informativa legale definitiva.",
      settingsLabel: "Gestisci i cookie",
      privacyLink: "Privacy",
      cookiesLink: "Informativa sui cookie",
      sections: [
        {
          title: "Chi è responsabile",
          paragraphs: [
            "Il titolare ha confermato che BUSNET opera con la propria Partita IVA. Prima della pubblicazione occorre verificare la denominazione ufficiale dell'operatore, un contatto privacy pubblico e quali dati devono essere divulgati. Non aggiungere numeri di documenti personali, firme, dati bancari o un indirizzo privato, salvo conferma di un professionista che uno specifico dato sia obbligatorio.",
          ],
        },
        {
          title: "Dati trattati",
          paragraphs: [
            "Per cercare viaggi e creare prenotazioni, BUSNET può trattare i dati di contatto e di viaggio inseriti dal passeggero e le informazioni necessarie per gestire la prenotazione.",
            "Con il consenso alle statistiche, il sistema può trattare un identificativo pseudonimo di sessione, il nome dell'evento, il percorso della pagina, gli identificativi della tratta, il numero di risultati e un codice tecnico di errore. Nome, telefono, email, dati del passaporto e identificativo della prenotazione non devono essere inviati a GA4.",
          ],
        },
        {
          title: "Finalità e basi giuridiche",
          paragraphs: [
            "I dati della prenotazione sono utilizzati per gestire la richiesta del passeggero e organizzare il viaggio. Le statistiche facoltative vengono avviate solo dopo il relativo consenso. Il titolare deve confermare la base giuridica di ogni finalità prima della pubblicazione.",
          ],
        },
        {
          title: "Pagamenti",
          paragraphs: [
            "Attualmente BUSNET offre una piattaforma per prenotare biglietti e non incassa pagamenti tramite il sito né tratta dati di pagamento. Il passeggero paga direttamente l'autista al momento della salita. Questo pagamento avviene al di fuori dei sistemi di pagamento BUSNET.",
          ],
        },
        {
          title: "Servizi e destinatari",
          paragraphs: [
            "Le informazioni della prenotazione possono essere condivise con il vettore nella misura necessaria al viaggio. Supabase è utilizzato per conservare i dati BUSNET. Google Tag Manager carica i tag configurati e GA4 può ricevere eventi statistici consentiti solo dopo il consenso. Le integrazioni pubblicitarie vengono attivate separatamente e solo con il consenso appropriato.",
          ],
        },
        {
          title: "Conservazione",
          paragraphs: [
            "La documentazione tecnica menziona un periodo provvisorio di 30 giorni per i dati di marketing, ma la cancellazione automatica non è configurata. Non è un periodo approvato. I tempi di conservazione di prenotazioni e dati statistici devono essere definiti e implementati prima di attivare il tracciamento.",
          ],
        },
        {
          title: "Diritti e richieste",
          paragraphs: [
            "A seconda della normativa applicabile, puoi chiedere accesso, rettifica, cancellazione o limitazione, opporti al trattamento, revocare il consenso o presentare un reclamo all'autorità di controllo. Prima della pubblicazione il titolare deve confermare e aggiungere un contatto per queste richieste.",
          ],
        },
        {
          title: "Trattamento internazionale",
          paragraphs: [
            "Prima dell'approvazione occorre verificare e descrivere i paesi in cui Google, Supabase e i vettori trattano i dati, le relative garanzie contrattuali e le garanzie per eventuali trasferimenti internazionali.",
          ],
        },
      ],
    },
    cookies: {
      title: "Informativa sui cookie",
      description: "Bozza dell'informativa sui cookie e delle preferenze di consenso BUSNET UA.",
      draftNotice: "BOZZA. L'elenco dei cookie e la loro durata devono essere verificati rispetto ai tag GTM pubblicati prima dell'approvazione.",
      intro: "Il sito utilizza tecnologie essenziali per funzionare. Le tecnologie statistiche e pubblicitarie devono essere avviate solo secondo le tue scelte e la normativa applicabile.",
      settingsLabel: "Apri le impostazioni del consenso",
      privacyLink: "Privacy",
      cookiesLink: "Informativa sui cookie",
      sections: [
        {
          title: "Categorie di tecnologie",
          paragraphs: [
            "Le tecnologie essenziali sono necessarie per le funzioni di base del sito e non possono essere disattivate dalle impostazioni di marketing.",
            "Le tecnologie statistiche, incluso GA4 tramite Google Tag Manager, servono a comprendere l'uso del sito e dovrebbero caricarsi solo dopo il consenso alle statistiche.",
            "Le tecnologie pubblicitarie possono essere utilizzate per misurare la pubblicità solo dopo una configurazione separata e il relativo consenso. Non sono considerate attive per impostazione predefinita.",
          ],
        },
        {
          title: "Come funziona il consenso",
          paragraphs: [
            "Puoi accettare tutte le categorie facoltative, rifiutarle o scegliere singolarmente. La scelta viene salvata insieme alla versione dell'informativa. Puoi modificarla in seguito tramite il controllo delle impostazioni cookie nel piè di pagina.",
            "Nell'implementazione attuale, Google Tag Manager resta bloccato finché non sono configurate una versione del consenso e le impostazioni richieste per l'endpoint. La sola presenza dell'ID del container non significa che il tracciamento sia attivo.",
          ],
        },
        {
          title: "Nomi e durata",
          paragraphs: [
            "I nomi esatti dei cookie, le voci di archiviazione locale e la loro durata dipendono dalla configurazione finale di GTM e dei fornitori. Devono essere verificati con l'anteprima GTM e aggiunti qui prima della pubblicazione. I cookie facoltativi non devono essere installati prima del consenso.",
          ],
        },
        {
          title: "Modificare la scelta",
          paragraphs: [
            "Puoi revocare o modificare il consenso in qualsiasi momento tramite “Impostazioni dei cookie” nel piè di pagina. La revoca non pregiudica la liceità del trattamento precedente.",
          ],
        },
      ],
    },
  },
};

function localeFromPath(pathname: string): Locale {
  if (pathname.startsWith("/en/")) return "en";
  if (pathname.startsWith("/it/")) return "it";
  return "uk";
}

function policyPath(locale: Locale, kind: PolicyKind): string {
  return locale === "uk" ? `/${kind}` : `/${locale}/${kind}`;
}

function updateLink(rel: string, href: string, hreflang?: string): HTMLLinkElement {
  const selector = hreflang
    ? `link[rel="${rel}"][hreflang="${hreflang}"]`
    : `link[rel="${rel}"]`;
  let link = document.head.querySelector<HTMLLinkElement>(selector);
  if (!link) {
    link = document.createElement("link");
    link.rel = rel;
    if (hreflang) link.hreflang = hreflang;
    document.head.appendChild(link);
  }
  link.href = href;
  return link;
}

export function LegalPolicyPage({ kind }: { kind: PolicyKind }) {
  const { pathname } = useLocation();
  const { i18n } = useTranslation();
  const { resolved, tokens } = useTheme();
  const locale = localeFromPath(pathname);
  const copy = POLICY_COPY[locale][kind];
  const localizedPath = policyPath(locale, kind);

  useEffect(() => {
    if (i18n.language !== locale) void i18n.changeLanguage(locale);

    const pageUrl = new URL(localizedPath, "https://www.busnetua.it").href;
    const previousTitle = document.title;
    const previousLang = document.documentElement.lang;
    const description = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    const ogTitle = document.querySelector<HTMLMetaElement>('meta[property="og:title"]');
    const ogDescription = document.querySelector<HTMLMetaElement>('meta[property="og:description"]');
    const ogUrl = document.querySelector<HTMLMetaElement>('meta[property="og:url"]');
    const robots = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    const previousDescription = description?.content;
    const previousOgTitle = ogTitle?.content;
    const previousOgDescription = ogDescription?.content;
    const previousOgUrl = ogUrl?.content;
    const previousRobots = robots?.content;
    const previousCanonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href ?? null;
    const canonical = updateLink("canonical", pageUrl);
    const previousAlternates = (["uk", "en", "it", "x-default"] as const).map((lang) => {
      const hreflang = lang === "x-default" ? "x-default" : lang;
      const link = document.head.querySelector<HTMLLinkElement>(
        `link[rel="alternate"][hreflang="${hreflang}"]`,
      );
      return { hreflang, href: link?.href ?? null };
    });

    document.title = `${copy.title} | BUSNET UA`;
    document.documentElement.lang = locale;
    if (description) description.content = copy.description;
    if (ogTitle) ogTitle.content = `${copy.title} | BUSNET UA`;
    if (ogDescription) ogDescription.content = copy.description;
    if (ogUrl) ogUrl.content = pageUrl;
    if (robots) robots.content = "noindex, nofollow";
    for (const language of ["uk", "en", "it"] as const) {
      updateLink("alternate", new URL(policyPath(language, kind), "https://www.busnetua.it").href, language);
    }
    updateLink("alternate", new URL(policyPath("uk", kind), "https://www.busnetua.it").href, "x-default");
    window.busnetMarketing?.refresh();

    return () => {
      document.title = previousTitle;
      document.documentElement.lang = previousLang;
      if (description && previousDescription !== undefined) description.content = previousDescription;
      if (ogTitle && previousOgTitle !== undefined) ogTitle.content = previousOgTitle;
      if (ogDescription && previousOgDescription !== undefined) ogDescription.content = previousOgDescription;
      if (ogUrl && previousOgUrl !== undefined) ogUrl.content = previousOgUrl;
      if (robots && previousRobots !== undefined) robots.content = previousRobots;
      if (previousCanonical) canonical.href = previousCanonical;
      else canonical.remove();
      for (const previous of previousAlternates) {
        const link = document.head.querySelector<HTMLLinkElement>(
          `link[rel="alternate"][hreflang="${previous.hreflang}"]`,
        );
        if (previous.href && link) link.href = previous.href;
        else link?.remove();
      }
    };
  }, [copy, i18n, kind, locale, localizedPath]);

  const privacyPath = policyPath(locale, "privacy");
  const cookiesPath = policyPath(locale, "cookies");

  return (
    <article className="legal-policy" data-theme={resolved} style={{ color: tokens.colorText }}>
      <div className="legal-policy__draft" role="alert">
        <strong>{copy.draftNotice}</strong>
      </div>
      <header className="legal-policy__header">
        <h1>{copy.title}</h1>
        <p>{copy.intro}</p>
      </header>
      <div className="legal-policy__sections">
        {copy.sections.map((section) => (
          <section
            className="legal-policy__section"
            key={section.title}
            style={{ background: tokens.colorBgCard, borderColor: tokens.colorBorder }}
          >
            <h2>{section.title}</h2>
            {section.paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
          </section>
        ))}
      </div>
      <nav className="legal-policy__links" aria-label={locale === "uk" ? "Юридичні документи" : "Legal documents"}>
        <Link aria-current={kind === "privacy" ? "page" : undefined} to={privacyPath}>{copy.privacyLink}</Link>
        <Link aria-current={kind === "cookies" ? "page" : undefined} to={cookiesPath}>{copy.cookiesLink}</Link>
        <button
          className="legal-policy__settings"
          onClick={() => window.busnetMarketing?.openSettings()}
          type="button"
        >
          {copy.settingsLabel}
        </button>
      </nav>
    </article>
  );
}
