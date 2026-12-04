import { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useTheme } from "@/theme";
import "./LegalPolicyPage.css";

type PolicyKind = "privacy" | "cookies" | "terms";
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
  termsLink: string;
  sections: PolicySection[];
}

const POLICY_COPY: Record<Locale, Record<PolicyKind, PolicyCopy>> = {
  uk: {
    privacy: {
      title: "Політика конфіденційності",
      description: "Інформація про обробку персональних даних платформою BUSNET.",
      draftNotice: "",
      intro: "Ця сторінка пояснює, як BUSNET обробляє дані під час пошуку рейсів, створення бронювання та користування обліковим записом.",
      settingsLabel: "Налаштувати cookies",
      privacyLink: "Конфіденційність",
      cookiesLink: "Політика cookies",
      termsLink: "Умови бронювання",
      sections: [
        {
          title: "Хто відповідає за дані",
          paragraphs: [
            "Оператор: MAZURYK TETIANA, ditta individuale, Partita IVA 04676900246, Valdagno, Italy. Контакт щодо приватності: ua.infobus@gmail.com. Повна домашня адреса не публікується.",
          ],
        },
        {
          title: "Які дані обробляються",
          paragraphs: [
            "Для бронювання BUSNET обробляє ім’я та прізвище пасажира, email і телефон контактної особи, маршрут, дату поїздки, кількість пасажирів і відомості про бронювання. Для облікового запису обробляються дані, потрібні для входу, а також ім’я та телефон профілю. Сайт не запитує паспортні дані або дані банківської картки.",
            "Для пошуку рейсу AL-TRANS отримує параметри маршруту, дату та кількість пасажирів; контактні дані пасажира цьому пошуковому запиту не передаються.",
          ],
        },
        {
          title: "Мета та правова підстава",
          paragraphs: [
            "Дані, необхідні для бронювання, обробляються для дій на запит пасажира до укладення договору та організації поїздки; окремі записи можуть зберігатися для виконання юридичних обов’язків. Перевізник відповідає за виконання поїздки та може обробляти дані згідно зі своєю політикою. BUSNET використовує Google Analytics 4 через Google Tag Manager для необов’язкової статистики відвідувань і воронки бронювання лише після згоди на аналітику. За окремо версійованої згоди власна аналітика також зберігає псевдонімізовану сесію, домен джерела переходу та загальну категорію пристрою. Якщо зазначено в банері згоди, BUSNET також зберігає приблизні місто та країну, визначені Vercel за IP-адресою; сесії видаляються приблизно через 30 днів. IP-адреси й точна геолокація не зберігаються в аналітичних записах; особисті дані пасажирів до аналітики не передаються. Meta Pixel і рекламне відстеження не ввімкнені; згоду можна відкликати в налаштуваннях cookies.",
          ],
        },
        {
          title: "Оплата",
          paragraphs: [
            "BUSNET не приймає оплату за поїздку через сайт і не зберігає дані платіжних карток. Пасажир оплачує перевезення безпосередньо перевізнику/водієві. BUSNET не здійснює повернення оплати за перевезення.",
          ],
        },
        {
          title: "Сервіси та одержувачі",
          paragraphs: [
            "Після створення бронювання оператор вручну передає обраному перевізнику лише необхідні дані: ім’я, телефон, маршрут, дату та кількість пасажирів. Автоматичного передавання даних бронювання перевізнику немає. Дані BUSNET зберігаються в Supabase; основний регіон проєкту — West EU (Ireland). Сайт розміщується через Vercel. Якщо ви дали згоду на аналітику, Google Analytics 4 через Google Tag Manager отримує дані про перегляди публічних сторінок і вибрані події пошуку та бронювання; імена, email і телефони пасажирів до GA4 не передаються. За окремо версійованої згоди BUSNET зберігає домен джерела переходу й загальну категорію пристрою, але не повну адресу переходу, IP-адресу чи точну геолокацію в аналітичних записах.",
          ],
        },
        {
          title: "Строки зберігання",
          paragraphs: [
            "Дані бронювання зберігаються, поки потрібні для обробки бронювання, звернень щодо поїздки та виконання застосовних юридичних обов’язків. Автоматичне видалення бронювань наразі не налаштоване; запити щодо видалення розглядаються вручну з урахуванням обов’язків щодо зберігання.",
          ],
        },
        {
          title: "Ваші права та запити",
          paragraphs: [
            "Ви можете звернутися щодо доступу, виправлення, видалення або обмеження обробки даних, заперечити проти обробки чи відкликати згоду, якщо обробка ґрунтується на згоді. Надсилайте запити на ua.infobus@gmail.com. Ви також можете звернутися до наглядового органу з питань захисту даних.",
          ],
        },
        {
          title: "Міжнародна обробка",
          paragraphs: [
            "Перевізники можуть бути розташовані в Україні, Італії, Польщі, Німеччині, Чехії та інших країнах ЄС. Тому залежно від обраного маршруту дані можуть передаватися за межі Європейської економічної зони лише в обсязі, необхідному для запитаної поїздки. Google може обробляти аналітичні дані поза ЄЕЗ відповідно до чинних умов Google щодо обробки та міжнародної передачі даних.",
          ],
        },
      ],
    },
    cookies: {
      title: "Політика cookies",
      description: "Інформація про cookies та локальне сховище сайту BUSNET.",
      draftNotice: "",
      intro: "BUSNET використовує необхідне сховище браузера для роботи сайту та збереження вибору користувача.",
      settingsLabel: "Відкрити налаштування згоди",
      privacyLink: "Конфіденційність",
      cookiesLink: "Політика cookies",
      termsLink: "Умови бронювання",
      sections: [
        {
          title: "Категорії технологій",
          paragraphs: [
            "Для гостьового бронювання сайт використовує localStorage, щоб зберегти номер бронювання, claim-токен і контактні дані для подальшого приєднання бронювання до облікового запису.",
            "Google Analytics 4 через Google Tag Manager використовується лише для необов’язкової аналітики після вашої згоди. Вона вимірює перегляди публічних сторінок і вибрані події пошуку та бронювання; ім’я, email і телефон пасажира до GA4 не передаються. За окремої версії згоди BUSNET також зберігає домен джерела переходу та загальну категорію пристрою. Якщо зазначено в банері згоди, приблизні місто та країна визначаються Vercel за IP-адресою; сесії видаляються приблизно через 30 днів. IP-адреси, повний URL переходу та точна геолокація не зберігаються в аналітичних записах. Meta Pixel і рекламне відстеження не ввімкнені.",
          ],
        },
        {
          title: "Як працює згода",
          paragraphs: [
            "Google Tag Manager і теги Google Analytics 4 завантажуються лише після згоди на аналітику. Якщо ви відхиляєте або відкликаєте згоду, BUSNET не надсилає подальші аналітичні події. Рекламне відстеження через Meta Pixel не ввімкнене.",
            "Вибір згоди зберігається до шести місяців або до зміни версії цієї політики. Ви можете змінити чи відкликати його в налаштуваннях cookies у футері сайту.",
          ],
        },
        {
          title: "Назви та строки дії",
          paragraphs: [
            "Запис гостьового бронювання видаляється з браузера після успішного приєднання бронювання до облікового запису; якщо цього не відбулося, він може залишатися до очищення сховища браузера.",
          ],
        },
        {
          title: "Зміна вибору",
          paragraphs: [
            "Ви можете змінити або відкликати згоду в будь-який час через налаштування cookies у футері сайту.",
          ],
        },
      ],
    },
    terms: {
      title: "Умови використання та бронювання",
      description: "Основні умови користування платформою BUSNET і бронювання поїздок.",
      draftNotice: "",
      intro: "BUSNET допомагає знаходити рейси та надсилати запити на бронювання. Перевезення виконує обраний перевізник.",
      settingsLabel: "Налаштувати cookies",
      privacyLink: "Конфіденційність",
      cookiesLink: "Політика cookies",
      termsLink: "Умови бронювання",
      sections: [
        {
          title: "Оператор і контакти",
          paragraphs: [
            "Оператор: MAZURYK TETIANA, ditta individuale, Partita IVA 04676900246, Valdagno, Italy. Контакт: ua.infobus@gmail.com.",
          ],
        },
        {
          title: "Роль BUSNET і бронювання",
          paragraphs: [
            "BUSNET є платформою пошуку та бронювання і не є перевізником. Після надсилання форми BUSNET створює запис бронювання, а оператор вручну передає необхідні дані обраному перевізнику. Перевезення надає перевізник; умови поїздки та її фактичне підтвердження залежать від перевізника.",
          ],
        },
        {
          title: "Оплата",
          paragraphs: [
            "BUSNET не приймає оплату за перевезення через сайт і не зберігає карткові дані. Пасажир оплачує поїздку безпосередньо перевізнику/водієві згідно з умовами перевізника.",
          ],
        },
        {
          title: "Зміни, скасування та повернення",
          paragraphs: [
            "Перевізник відповідає за виконання поїздки та встановлені ним правила зміни або скасування. BUSNET не повертає кошти за перевезення, які не приймав. Щоб повідомити про зміну або скасування, зверніться до BUSNET за адресою ua.infobus@gmail.com; звернення за потреби передається перевізнику.",
          ],
        },
        {
          title: "Контакт",
          paragraphs: [
            "З питаннями щодо бронювання або цих умов звертайтеся на ua.infobus@gmail.com.",
          ],
        },
      ],
    },
  },
  en: {
    privacy: {
      title: "Privacy policy",
      description: "Information about personal data processing by the BUSNET platform.",
      draftNotice: "",
      intro: "This page explains how BUSNET processes data when you search for trips, create a booking, or use an account.",
      settingsLabel: "Manage cookies",
      privacyLink: "Privacy policy",
      cookiesLink: "Cookie policy",
      termsLink: "Booking terms",
      sections: [
        {
          title: "Controller and contact",
          paragraphs: [
            "Operator: MAZURYK TETIANA, ditta individuale, Partita IVA 04676900246, Valdagno, Italy. Privacy contact: ua.infobus@gmail.com. The full residential address is not published.",
          ],
        },
        {
          title: "Data processed",
          paragraphs: [
            "For a booking, BUSNET processes the passenger's first and last name, the contact person's email and phone number, route, travel date, passenger count, and booking details. For an account, it processes login details and the name and phone number in the profile. The website does not request passport details or payment-card data.",
            "To search for trips, AL-TRANS receives route, travel-date, and passenger-count parameters. Passenger contact details are not included in that search request.",
          ],
        },
        {
          title: "Purposes and legal bases",
          paragraphs: [
            "Data needed for a booking is processed to take steps at the passenger's request before a contract and to arrange the trip; certain records may be retained to meet legal obligations. The carrier is responsible for operating the trip and may process data under its own privacy notice. BUSNET uses Google Analytics 4 through Google Tag Manager for optional visit and booking-funnel statistics only after analytics consent. With a separately versioned consent, first-party analytics also stores a pseudonymous session, referring domain, and broad device category. When disclosed in the consent banner, BUSNET also stores an approximate city and country inferred by Vercel from the IP address; sessions are deleted after approximately 30 days. IP addresses and precise location are not stored in analytics records, and passenger personal data is not sent to analytics. Meta Pixel and advertising tracking are not enabled; consent can be withdrawn in cookie settings.",
          ],
        },
        {
          title: "Payments",
          paragraphs: [
            "BUSNET does not collect transport payments through the website or store payment-card details. Passengers pay the carrier/driver directly. BUSNET does not issue refunds for transport payments.",
          ],
        },
        {
          title: "Services and recipients",
          paragraphs: [
            "After a booking is created, the operator manually provides the selected carrier with only the information needed for the trip: passenger name, phone, route, travel date, and passenger count. Booking data is not automatically sent to the carrier. BUSNET data is stored using Supabase; the project's main region is West EU (Ireland). The website is hosted through Vercel. If you consent to analytics, Google Analytics 4 through Google Tag Manager receives public-page views and selected search and booking events; passenger names, email addresses, and phone numbers are not sent to GA4. With a separately versioned consent, BUSNET stores the referring domain and broad device category, but not the full referrer URL, IP address, or precise location in analytics records.",
          ],
        },
        {
          title: "Retention",
          paragraphs: [
            "Booking data is kept while needed to handle the booking, related enquiries, and applicable legal obligations. Automated deletion of bookings is not currently configured. Erasure requests are handled manually, subject to any applicable retention obligations.",
          ],
        },
        {
          title: "Your rights and requests",
          paragraphs: [
            "You may request access, rectification, erasure, or restriction, object to processing, and withdraw consent where processing is based on consent. Send requests to ua.infobus@gmail.com. You may also lodge a complaint with a data-protection supervisory authority.",
          ],
        },
        {
          title: "International processing",
          paragraphs: [
            "Selected carriers may be located in Ukraine, Italy, Poland, Germany, Czechia, or other EU countries. Depending on the selected route, necessary booking information may be provided to a carrier outside the European Economic Area. Google may process analytics data outside the EEA under its applicable data-processing and international-transfer terms.",
          ],
        },
      ],
    },
    cookies: {
      title: "Cookie policy",
      description: "Information about cookies and browser storage used by BUSNET.",
      draftNotice: "",
      intro: "BUSNET uses necessary browser storage for website operation and to remember your privacy choices.",
      settingsLabel: "Open consent settings",
      privacyLink: "Privacy policy",
      cookiesLink: "Cookie policy",
      termsLink: "Booking terms",
      sections: [
        {
          title: "Technology categories",
          paragraphs: [
            "For a guest booking, the website uses localStorage to keep the booking number, claim token, and contact details so the booking can later be linked to an account.",
            "Google Analytics 4 through Google Tag Manager is used for optional analytics only after your consent. It measures public-page views and selected search and booking events; passenger names, email addresses, and phone numbers are not sent to GA4. With a separately versioned consent, BUSNET also stores the referring domain and broad device category. When disclosed in the consent banner, approximate city and country are inferred by Vercel from the IP address; sessions are deleted after approximately 30 days. IP addresses, full referrer URLs, and precise location are not stored in analytics records. Meta Pixel and advertising tracking are not enabled.",
          ],
        },
        {
          title: "How consent works",
          paragraphs: [
            "Google Tag Manager and Google Analytics 4 tags load only after you consent to analytics. If you reject or withdraw consent, BUSNET does not send further analytics events. Meta Pixel advertising tracking is not enabled.",
            "Your consent choice is stored for up to six months or until this policy version changes. You can change or withdraw it in the cookie settings in the website footer.",
          ],
        },
        {
          title: "Names and lifetimes",
          paragraphs: [
            "For a guest booking, the browser stores the booking number, claim token, and contact details until the booking is successfully linked to an account. If it is not linked, the record may remain until browser storage is cleared.",
          ],
        },
        {
          title: "Changing your choice",
          paragraphs: [
            "You can change or withdraw your consent at any time using the cookie settings in the website footer.",
          ],
        },
      ],
    },
    terms: {
      title: "Website and booking terms",
      description: "Main terms for using BUSNET and requesting a trip booking.",
      draftNotice: "",
      intro: "BUSNET helps passengers find trips and submit booking requests. The selected carrier operates the transport.",
      settingsLabel: "Manage cookies",
      privacyLink: "Privacy policy",
      cookiesLink: "Cookie policy",
      termsLink: "Booking terms",
      sections: [
        {
          title: "Operator and contact",
          paragraphs: [
            "Operator: MAZURYK TETIANA, ditta individuale, Partita IVA 04676900246, Valdagno, Italy. Contact: ua.infobus@gmail.com.",
          ],
        },
        {
          title: "BUSNET's role and bookings",
          paragraphs: [
            "BUSNET is a search and booking platform, not a carrier. When a passenger submits the form, BUSNET creates a booking record and the operator manually provides the necessary details to the selected carrier. The carrier provides the transport; trip terms and final confirmation depend on the carrier.",
          ],
        },
        {
          title: "Payment",
          paragraphs: [
            "BUSNET does not collect transport payments through the website or store card details. The passenger pays the carrier/driver directly under the carrier's terms.",
          ],
        },
        {
          title: "Changes, cancellations, and refunds",
          paragraphs: [
            "The carrier is responsible for operating the trip and setting its change and cancellation rules. BUSNET does not refund transport payments that it did not collect. To report a change or cancellation, contact ua.infobus@gmail.com; where needed, the request will be passed to the carrier.",
          ],
        },
        {
          title: "Contact",
          paragraphs: [
            "For booking questions or these terms, contact ua.infobus@gmail.com.",
          ],
        },
      ],
    },
  },
  it: {
    privacy: {
      title: "Informativa sulla privacy",
      description: "Informazioni sul trattamento dei dati personali da parte della piattaforma BUSNET.",
      draftNotice: "",
      intro: "Questa pagina spiega come BUSNET tratta i dati quando cerchi viaggi, crei una prenotazione o utilizzi un account.",
      settingsLabel: "Gestisci i cookie",
      privacyLink: "Privacy",
      cookiesLink: "Informativa sui cookie",
      termsLink: "Condizioni di prenotazione",
      sections: [
        {
          title: "Titolare e contatti",
          paragraphs: [
            "Titolare: MAZURYK TETIANA, ditta individuale, Partita IVA 04676900246, Valdagno, Italia. Contatto privacy: ua.infobus@gmail.com. L'indirizzo residenziale completo non è pubblicato.",
          ],
        },
        {
          title: "Dati trattati",
          paragraphs: [
            "Per una prenotazione, BUSNET tratta nome e cognome del passeggero, email e telefono della persona di contatto, tratta, data del viaggio, numero di passeggeri e dati della prenotazione. Per un account tratta i dati necessari all'accesso e nome e telefono del profilo. Il sito non richiede dati del passaporto o della carta di pagamento.",
            "Per cercare i viaggi, AL-TRANS riceve i parametri della tratta, la data e il numero di passeggeri. I dati di contatto del passeggero non sono inclusi nella richiesta di ricerca.",
          ],
        },
        {
          title: "Finalità e basi giuridiche",
          paragraphs: [
            "I dati necessari alla prenotazione sono trattati per dare seguito alla richiesta del passeggero prima della conclusione del contratto e organizzare il viaggio; alcuni dati possono essere conservati per adempiere agli obblighi di legge. Il vettore è responsabile dell'esecuzione del viaggio e può trattare i dati secondo la propria informativa. BUSNET utilizza Google Analytics 4 tramite Google Tag Manager per statistiche facoltative sulle visite e sul percorso di prenotazione solo dopo il consenso all'analisi. Con una versione del consenso distinta, l'analisi proprietaria conserva anche una sessione pseudonimizzata, il dominio di provenienza e la categoria generale del dispositivo. Se indicato nel banner del consenso, BUSNET conserva anche città e paese approssimativi ricavati da Vercel dall'indirizzo IP; le sessioni vengono eliminate dopo circa 30 giorni. IP e posizione precisa non vengono conservati nei dati analitici; i dati personali dei passeggeri non vengono inviati all'analisi. Meta Pixel e il tracciamento pubblicitario non sono attivi; il consenso può essere revocato nelle impostazioni cookie.",
          ],
        },
        {
          title: "Pagamenti",
          paragraphs: [
            "BUSNET non incassa pagamenti per il trasporto tramite il sito e non conserva dati delle carte. Il passeggero paga direttamente il vettore/autista. BUSNET non effettua rimborsi per pagamenti del trasporto.",
          ],
        },
        {
          title: "Servizi e destinatari",
          paragraphs: [
            "Dopo la creazione della prenotazione, l'operatore comunica manualmente al vettore scelto solo i dati necessari al viaggio: nome del passeggero, telefono, tratta, data e numero di passeggeri. I dati della prenotazione non vengono inviati automaticamente al vettore. I dati BUSNET sono conservati tramite Supabase; la regione principale del progetto è West EU (Irlanda). Il sito è ospitato tramite Vercel. Se acconsenti all'analisi, Google Analytics 4 tramite Google Tag Manager riceve visualizzazioni delle pagine pubbliche e alcuni eventi di ricerca e prenotazione; nome, email e telefono dei passeggeri non vengono inviati a GA4. Con una versione del consenso distinta, BUSNET conserva anche il dominio di provenienza e la categoria generale del dispositivo, ma non l'URL completo, l'indirizzo IP o la posizione precisa nei dati analitici.",
          ],
        },
        {
          title: "Conservazione",
          paragraphs: [
            "I dati della prenotazione sono conservati finché necessari per gestire la prenotazione, le richieste correlate e gli obblighi di legge applicabili. La cancellazione automatica delle prenotazioni non è attualmente configurata. Le richieste di cancellazione vengono gestite manualmente, nel rispetto degli eventuali obblighi di conservazione.",
          ],
        },
        {
          title: "Diritti e richieste",
          paragraphs: [
            "Puoi chiedere accesso, rettifica, cancellazione o limitazione, opporti al trattamento e revocare il consenso quando il trattamento si basa sul consenso. Invia le richieste a ua.infobus@gmail.com. Puoi inoltre presentare un reclamo all'autorità di controllo per la protezione dei dati.",
          ],
        },
        {
          title: "Trattamento internazionale",
          paragraphs: [
            "I vettori scelti possono trovarsi in Ucraina, Italia, Polonia, Germania, Repubblica Ceca o in altri paesi dell'UE. A seconda della tratta scelta, le informazioni necessarie alla prenotazione possono essere comunicate a un vettore fuori dallo Spazio economico europeo. Google può trattare i dati statistici fuori dal SEE secondo i termini applicabili al trattamento e ai trasferimenti internazionali.",
          ],
        },
      ],
    },
    cookies: {
      title: "Informativa sui cookie",
      description: "Informazioni sui cookie e sull'archiviazione nel browser utilizzati da BUSNET.",
      draftNotice: "",
      intro: "BUSNET utilizza l'archiviazione necessaria nel browser per il funzionamento del sito e per ricordare le preferenze privacy.",
      settingsLabel: "Apri le impostazioni del consenso",
      privacyLink: "Privacy",
      cookiesLink: "Informativa sui cookie",
      termsLink: "Condizioni di prenotazione",
      sections: [
        {
          title: "Tecnologie utilizzate",
          paragraphs: [
            "Per una prenotazione ospite, il sito utilizza localStorage per conservare numero della prenotazione, token di richiesta e dati di contatto, così da collegare successivamente la prenotazione a un account.",
            "Google Analytics 4 tramite Google Tag Manager viene utilizzato per statistiche facoltative solo dopo il tuo consenso. Misura le visualizzazioni delle pagine pubbliche e alcuni eventi di ricerca e prenotazione; nome, email e telefono dei passeggeri non vengono inviati a GA4. Con una versione del consenso distinta, BUSNET salva anche il dominio di provenienza e la categoria generale del dispositivo. Se indicato nel banner del consenso, città e paese approssimativi sono ricavati da Vercel dall'indirizzo IP; le sessioni vengono eliminate dopo circa 30 giorni. IP, URL completi di provenienza e posizione precisa non vengono conservati nei dati analitici. Meta Pixel e il tracciamento pubblicitario non sono attivi.",
          ],
        },
        {
          title: "Come funziona il consenso",
          paragraphs: [
            "Google Tag Manager e i tag Google Analytics 4 vengono caricati solo dopo il consenso all'analisi. Se rifiuti o revochi il consenso, BUSNET non invia ulteriori eventi statistici. Il tracciamento pubblicitario tramite Meta Pixel non è attivo.",
            "La scelta del consenso viene conservata fino a sei mesi o fino alla modifica della versione di questa informativa. Puoi modificarla o revocarla nelle impostazioni cookie nel piè di pagina del sito.",
          ],
        },
        {
          title: "Nomi e durata",
          paragraphs: [
            "Per una prenotazione ospite, il browser conserva numero della prenotazione, token di richiesta e dati di contatto finché la prenotazione non viene collegata correttamente a un account. Se il collegamento non avviene, il record può rimanere finché non vengono cancellati i dati del browser.",
          ],
        },
        {
          title: "Modificare la scelta",
          paragraphs: [
            "Puoi modificare o revocare il consenso in qualsiasi momento tramite le impostazioni cookie nel piè di pagina del sito.",
          ],
        },
      ],
    },
    terms: {
      title: "Condizioni del sito e di prenotazione",
      description: "Condizioni principali per l'utilizzo di BUSNET e la richiesta di prenotazione.",
      draftNotice: "",
      intro: "BUSNET aiuta i passeggeri a trovare viaggi e inviare richieste di prenotazione. Il trasporto è effettuato dal vettore scelto.",
      settingsLabel: "Gestisci i cookie",
      privacyLink: "Privacy",
      cookiesLink: "Informativa sui cookie",
      termsLink: "Condizioni di prenotazione",
      sections: [
        {
          title: "Operatore e contatti",
          paragraphs: [
            "Operatore: MAZURYK TETIANA, ditta individuale, Partita IVA 04676900246, Valdagno, Italia. Contatto: ua.infobus@gmail.com.",
          ],
        },
        {
          title: "Ruolo di BUSNET e prenotazioni",
          paragraphs: [
            "BUSNET è una piattaforma di ricerca e prenotazione, non un vettore. Quando il passeggero invia il modulo, BUSNET crea una registrazione della prenotazione e l'operatore comunica manualmente i dati necessari al vettore scelto. Il trasporto è fornito dal vettore; le condizioni del viaggio e la conferma finale dipendono dal vettore.",
          ],
        },
        {
          title: "Pagamento",
          paragraphs: [
            "BUSNET non incassa pagamenti per il trasporto tramite il sito e non conserva dati delle carte. Il passeggero paga direttamente il vettore/autista secondo le condizioni del vettore.",
          ],
        },
        {
          title: "Modifiche, cancellazioni e rimborsi",
          paragraphs: [
            "Il vettore è responsabile dell'esecuzione del viaggio e stabilisce le regole di modifica e cancellazione. BUSNET non rimborsa pagamenti per il trasporto che non ha incassato. Per segnalare una modifica o una cancellazione, scrivi a ua.infobus@gmail.com; se necessario, la richiesta sarà inoltrata al vettore.",
          ],
        },
        {
          title: "Contatti",
          paragraphs: [
            "Per domande sulla prenotazione o sulle presenti condizioni, contatta ua.infobus@gmail.com.",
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
      {copy.draftNotice && (
        <div className="legal-policy__draft" role="alert">
          <strong>{copy.draftNotice}</strong>
        </div>
      )}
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
        <Link aria-current={kind === "terms" ? "page" : undefined} to={policyPath(locale, "terms")}>{copy.termsLink}</Link>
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
