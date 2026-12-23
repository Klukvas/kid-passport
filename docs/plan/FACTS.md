# FACTS — проверка фактов по первоисточникам (шаг 0)

Дата доступа ко всем источникам: **2026-12-23**. Цитаты приведены на языке источника. Документ — технические вводные, не юридическое и не медицинское заключение.

Статусы: **подтверждено** — прочитан первоисточник; **частично** — часть факта прочитана, пробел указан; **не подтверждено** — первоисточник не найден или не открылся. «Вывод» означает наше толкование, а не слова источника.

## Сводка

| № | Факт | Статус |
|---|---|---|
| A1 | Apple: подписка с сайта разрешена, если она же есть как IAP (3.1.3(b)) | подтверждено |
| A2 | Google Play: consumption-only без Play Billing разрешён | подтверждено |
| A3 | Creem: события, подпись, тело, API, повторы | подтверждено; порядок доставки не документирован |
| A3 | Creem: допустимость нашей категории | частично, нужен ответ Creem |
| B1 | RevenueCat: вебхуки, восстановление, слияние прав | подтверждено |
| B2 | LLM в ЕС без хранения: условия | подтверждено; доступ к отдельным моделям частично |
| B3 | Украина: календарь прививок, осмотры | подтверждено |
| B3 | Польша: PSO 2026 и PSO 2027 | подтверждено |
| B3 | Польша: осмотры | подтверждено; перевод «gimnazjum» на нынешние классы частично |
| B4 | Украина: уведомление Уполномоченного | подтверждено: **нужно** |

---

## A1. Apple App Review Guidelines — подтверждено

Источник: https://developer.apple.com/app-store/review/guidelines/

- **3.1.1**: "If you want to unlock features or functionality within your app, (by way of example: subscriptions, …) you must use in-app purchase." Там же: "you should make sure you have a restore mechanism for any restorable in-app purchases."
- **3.1.1(a)**: "In all other storefronts, except for the United States storefront, where this prohibition does not apply, apps and their metadata may not include buttons, external links, or other calls to action that direct customers to purchasing mechanisms other than in-app purchase."
- **3.1.3**: "Developers can send communications outside of the app to their user base about purchasing methods other than in-app purchase."
- **3.1.3(a) Reader** — только "magazines, newspapers, books, audio, music, and video". К нам не относится.
- **3.1.3(b) Multiplatform Services** — **наше основание**: "Apps that operate across multiple platforms may allow users to access content, subscriptions, or features they have acquired in your app on other platforms or your web site, including consumable items in multi-platform games, provided those items are also available as in-app purchases within the app."
- **3.1.3(f)** — только "VoIP, Cloud Storage, Email Services, or Web Hosting". Опираться на этот пункт нельзя.

**Вывод.** Схема брифа допустима: iOS открывает подписку, купленную на сайте, при условии что та же подписка продаётся как IAP. Кнопки, ссылки и призывы купить на сайте в приложении и метаданных запрещены; письма вне приложения разрешены.

## A2. Google Play Payments — подтверждено

Источники: https://support.google.com/googleplay/android-developer/answer/9858738?hl=en , https://support.google.com/googleplay/android-developer/answer/10281818?hl=en

- "Can I offer a consumption-only (reader) app on Google Play? Yes. Google Play allows any app to be consumption-only, even if it is part of a paid service. For example, a user could log in when the app opens and access content paid for somewhere else."
- "Other than the conditions described in Section 3, Section 8, and Section 9, apps may not lead users to a payment method other than Google Play's billing system." Запрет охватывает карточку в сторе, "In-app webviews, buttons, links, messaging, advertisements, or other calls to action" и "In-app user interface flows, including account creation or sign-up flows".
- Служебные ссылки: "Developers can refer users to administrative information – like an account management page, privacy policy, or to a help center – as long as the webpage does not eventually lead to an alternate payment method".
- Текст без ссылки ("Go to our website to upgrade your subscription to Premium") Google для consumption-only допускает. Бриф строже; оставляем строгий вариант.

**Вывод.** Страницы политики, помощи и удаления аккаунта, открываемые из Android, не должны вести к тарифам или оплате даже через шапку и подвал сайта.

## A3. Creem — подтверждено

Источники: https://docs.creem.io/code/webhooks , https://docs.creem.io/llms-full.txt , разделы https://docs.creem.io/api-reference/endpoint/ (`create-checkout`, `cancel-subscription`, `resume-subscription`, `upgrade-subscription`, `update-subscription`, `create-customer-billing`)

### События и действие у нас

| Событие | Что говорит документация | Действие (вывод) |
|---|---|---|
| `checkout.completed` | оформление завершено | связать подписку с семьёй |
| `subscription.paid` | первая оплата и каждое продление | **выдать или продлить доступ** |
| `subscription.active` | "Use only for synchronization, we encourage using `subscription.paid` for activating access." | только синхронизация |
| `subscription.trialing` | пробный период | доступ по политике пробного периода |
| `subscription.scheduled_cancel` | "remains active until `current_period_end_date`" | доступ до конца периода |
| `subscription.canceled` | отмена продавцом или клиентом; также когда сработала запланированная | конечное состояние |
| `subscription.past_due` | "CREEM will automatically retry the payment" | льготный период |
| `subscription.unpaid` | "suspend access according to your policy" | приостановить |
| `subscription.expired` | "Payment retries can happen at this stage, and the subscription status will be terminal only when status is changed to `canceled`." | приостановить, **но не считать конечным** |
| `subscription.paused` | подписка на паузе | приостановить |
| `subscription.update` | "updated without a change of status" | синхронизация |
| `refund.created`, `dispute.created` | возврат, спор | политика отзыва доступа |

### Подпись и тело

- Заголовок `creem-signature`; "HMAC-SHA256 algorithm with the webhook secret as the key, and the request payload as the message". Hex, по сырому телу. Метки времени нет, поэтому защита от повтора — дедупликация по `id`.
- Тело: `{ id: "evt_…", eventType, created_at: <мс, число>, object: {…} }`. У подписки: `id: "sub_…"`, `status`, `product`, `customer`, `current_period_start_date`, `current_period_end_date`, `canceled_at`, `updated_at`, `metadata`, `mode`. `product` и `customer` бывают строкой или объектом.
- У `checkout.completed` объект — checkout с `request_id`, `order`, `subscription`, `metadata`.
- Метаданные checkout переносятся на подписку, но в примере `subscription.active` их нет. Связь `sub_id → family_id` хранить в своей БД.

### Повторы и порядок

"If your endpoint doesn't respond with HTTP 200, CREEM retries at 30 seconds, 5 minutes, 30 minutes, and 6 hours — 5 attempts in total, and never after 24 hours. The same event can arrive more than once, so keep your handler idempotent."

Гарантия порядка не описана. После 24 часов событие само не придёт, нужна сверка через API.

### Валюты

- Валюта продукта — только **EUR или USD**. Покупатель может платить в местной валюте (например, PLN).
- Суммы — целые, в минорных единицах. С 2026-12-16 `tax_amount`, `discount_amount`, `amount_due`, `amount_paid` приходят в валюте продукта; фактически уплаченное — в полях `fx_*`.

### API

База `https://api.creem.io`, тест `https://test-api.creem.io`, заголовок `x-api-key`.

| Операция | Вызов |
|---|---|
| Оформление | `POST /v1/checkouts` — `product_id`, `request_id`, `customer`, `success_url`, `metadata` → `checkout_url` |
| Портал | `POST /v1/customers/billing` — `customer_id` → `customer_portal_link`, `expires_at`; запрашивать в момент клика |
| Отмена | `POST /v1/subscriptions/{id}/cancel` — `mode: immediate \| scheduled`; по умолчанию берётся настройка магазина, поэтому передавать явно |
| Возобновление | `POST /v1/subscriptions/{id}/resume` |
| Смена периода | `POST /v1/subscriptions/{id}/upgrade` — `product_id`, `update_behavior: proration-charge-immediately` (по умолчанию) `\| proration-charge \| proration-none` |

Расхождение в документации: страница Managing subscriptions показывает `/v1/customer-portal`; OpenAPI и страница портала — `/v1/customers/billing`. Берём второе, проверить в тестовом режиме.

### Проверка магазина — частично

Источник: https://docs.creem.io/merchant-of-record/account-reviews/account-reviews

- Медицинские приложения в списке запрещённых не названы, но есть общий пункт "Any other products that our providers and partners deem too risky".
- Запрещены "Fake or fraudulent documents, including, but not limited to, generators or templates for IDs, **passports**…" и "Spyware or parental control apps". **Риск:** название Kid Passport и детская тема могут вызвать ложное срабатывание (вывод). Владельцу стоит заранее описать продукт поддержке Creem.
- Для Generative AI действуют доп. требования (Customer Credits и Moderation API). Относятся ли они к разбору справок, из документации не ясно.
- "A visible support email is mandatory" — на сайте и в кабинете. "Users must be able to cancel subscriptions directly from your product."

---

## B1. RevenueCat — подтверждено

Источники: https://www.revenuecat.com/docs/integrations/webhooks , https://www.revenuecat.com/docs/integrations/webhooks/event-types-and-fields , https://www.revenuecat.com/docs/projects/restore-behavior

- **Тариф:** "Webhooks are available on our Pro plan".
- **Типы:** `TEST`, `INITIAL_PURCHASE`, `RENEWAL`, `CANCELLATION`, `UNCANCELLATION`, `NON_RENEWING_PURCHASE`, `SUBSCRIPTION_PAUSED` (только Google), `EXPIRATION`, `BILLING_ISSUE`, `PRODUCT_CHANGE`, `SUBSCRIPTION_EXTENDED`, `REFUND_REVERSED`, `INVOICE_ISSUANCE`, `TRANSFER`, `TEMPORARY_ENTITLEMENT_GRANT`, `PURCHASE_REDEEMED`, `EXPERIMENT_ENROLLMENT`, `VIRTUAL_CURRENCY_TRANSACTION`. Неизвестный тип — записать и ответить 200.
- **Смысл:** доступ снимает `EXPIRATION`. `CANCELLATION` — выключено автопродление или возврат (см. `cancel_reason`), доступ до `expiration_at_ms`. `BILLING_ISSUE` не означает окончания, есть `grace_period_expiration_at_ms`. `PRODUCT_CHANGE` не обязательно действует сразу.
- **Тело:** `{ api_version: "1.0", event: {…} }`. Поля: `id`, `type`, `event_timestamp_ms`, `app_user_id`, `original_app_user_id`, `aliases`, `subscriber_attributes`, `product_id`, `entitlement_ids`, `expiration_at_ms` (может быть null), `original_transaction_id`, `environment` (`SANDBOX`/`PRODUCTION`), `store`, `is_family_share`. В `TRANSFER` вместо `app_user_id` — `transferred_from` и `transferred_to`.
- **Дедупликация:** "Retries reuse the same `id` and `event_timestamp_ms`".
- **Поиск пользователя:** "make sure to search both the `original_app_user_id` and the `aliases` array."
- **Авторизация:** постоянный заголовок `Authorization`, задаётся в панели. Дополнительно можно включить HMAC: `X-RevenueCat-Webhook-Signature: t=<unix>,v1=<hex>`, SHA-256 по `"<timestamp>.<raw_json_body>"`, допуск 5 минут.
- **Повторы:** до 5 раз, примерно через 2.5, 5, 10, 20, 40 минут и далее около 80. RevenueCat советует после вебхука запрашивать `GET /subscribers`.

### Восстановление покупок

- Точное название настройки: **«Keep with original App User ID»** (Project settings → General → Transferring purchases seen on multiple App User IDs). По умолчанию стоит «Transfer to new App User ID».
- Пометка "Use with caution"; режим "only allowed for apps that require every customer to create an account before purchasing". Попытка с другого аккаунта возвращает `RECEIPT_ALREADY_IN_USE`.
- Следствие: другой аккаунт приложения на том же Apple ID не получит доступ даже новой покупкой. Нужны понятный экран и процедура поддержки.
- App User ID — наш UUID v4 пользователя, анонимные покупки не допускать.

### Слияние прав RevenueCat и Creem — возможно

App User ID задаём сами, в Creem передаём свои `metadata` и `request_id`. Оба источника сводятся к нашему `user_id`, а связь с `family_id` — в нашей БД. Право семьи = объединение активных прав по источникам. Менять архитектуру брифа не нужно.

---

## B2. LLM в ЕС без хранения данных

### Условия

| | OpenAI EU | Claude на Bedrock, eu-central-1 | Gemini на Vertex AI, `eu` |
|---|---|---|---|
| Где обработка | ЕЭЗ и Швейцария, `eu.api.openai.com` | **не только Франкфурт**: Франкфурт, Стокгольм, Милан, Испания, Ирландия, Париж | страны ЕС |
| Нужно одобрение | **да**: резидентность — через sales, ZDR — предварительное одобрение, изображения в ЕС — ещё одно | ZDR — **нет**, настраивается через API; доступ к модели — см. ниже | ZDR частично настраивается самостоятельно; исключение из журналов — при Google Cloud Master Agreement |
| Изображения | да | да | да |
| Исключение из ZDR | изображения, помеченные как CSAM | содержимое, помеченное как CSAM | журнал при подозрении на нарушение, до 90 дней, если договор — обычные условия GCP |
| Статус | подтверждено | подтверждено; доступ к Haiku 5.5 частично | подтверждено |

**OpenAI.** Источники: https://developers.openai.com/api/docs/guides/your-data , https://developers.openai.com/api/docs/guides/data-residency
- "Currently, these controls are subject to prior approval by OpenAI and acceptance of additional requirements". Без них журналы "retained for up to 30 days".
- "Image support in these regions requires additional approval" (строка Европы помечена звёздочкой).

**Bedrock.** Источники: https://docs.aws.amazon.com/bedrock/latest/userguide/data-retention.html , https://docs.aws.amazon.com/bedrock/latest/userguide/abuse-detection.html , https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-anthropic-claude-haiku-5-5.html , https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-anthropic-claude-haiku-4-5.html
- Режим `none`: "Zero data retention. Amazon Bedrock doesn't write your inputs or outputs to durable storage or share them with the model provider, except as the AWS Service Terms describe for content that automated systems flag as potential child sexual abuse material (CSAM)."
- Режим задаётся по региону и аккаунту или проекту, отдельно для `bedrock-runtime` и `bedrock-mantle`. Если модель требует хранения, запрос блокируется.
- Требуют хранения до 30 дней: Claude Fable 5, 5.1, 5.2 и Opus 5.6. Их не использовать.
- Во Франкфурте Haiku 5.5, Haiku 4.5 и Sonnet 5.5 на `bedrock-runtime` доступны **только** через профиль `eu.*` или `global.*`; In-Region — «No». Нужен `eu.anthropic.claude-haiku-5-5`. Профиль `global.*` запретить.
- Если нужен строго один регион: Haiku 4.5 доступен In-Region в Стокгольме и Ирландии на `bedrock-mantle`.
- Доступ: Haiku 4.5 открыт всем клиентам Bedrock; критерии для Haiku 5.5 видны только в консоли AWS (https://platform.claude.com/docs/en/build-with-claude/claude-in-amazon-bedrock). **Частично.**

**Vertex AI.** Источники: https://docs.cloud.google.com/gemini/platform/resources/zero-data-retention , https://docs.cloud.google.com/gemini/platform/resources/data-residency , https://docs.cloud.google.com/gemini/platform/models/safety/abuse-monitoring
- Global: "don't provide any data residency guarantees". Мультирегион `eu` "strictly covers data residency within EU member states".
- Для ZDR: отключить кеш, `store=false`, без журналов запросов и Grounding.
- "Only customers whose use of Google Cloud is governed by the Google Cloud Platform Terms of Service" попадают под журналирование подозрительных запросов: "stored securely for up to 90 days in the same region or multi-region"; их могут читать сотрудники Google. Клиенты с Master Agreement исключены.

### Цена одной страницы

Допущения: фото A4 1240×1754 px, 1 500 токенов инструкции, 800 токенов ответа, региональная цена, без НДС, кеша и повторов. Это расчёт, не замер.

| Модель | Цена за 1M, вход / выход | Токены изображения | Страница |
|---|---|---|---|
| **Claude Haiku 5.5**, Bedrock `eu` | $0.11 / $0.55 | 2 835 | **≈ $0.0009** |
| Claude Haiku 4.5, Bedrock `eu` | $1.10 / $5.50 | до 1 568 | ≈ $0.0078 |
| Claude Sonnet 5.5, Bedrock `eu` | $2.20 / $11.00 | 2 835 | ≈ $0.018 |
| gpt-6-luna, OpenAI EU | $0.11 / $0.55 | 2 574 ** | ≈ $0.0009 |
| gpt-6.1-terra, OpenAI EU | $1.10 / $5.50 | 2 574 ** | ≈ $0.0089 |
| Gemini 3.1 Flash-Lite, `eu` | $0.275 / $1.65 | 1 120 | ≈ $0.0020 |
| Gemini 3.5 Flash-Lite, `eu` | $0.33 / $2.75 | 1 120 | ≈ $0.0031 |

Источники цен: прайс AWS для eu-central-1 от 2026-12-22 (https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonBedrockFoundationModels/current/eu-central-1/index.csv) — для трёх моделей Claude; https://platform.claude.com/docs/en/about-claude/pricing ; https://developers.openai.com/api/docs/pricing ; https://cloud.google.com/model-garden/pricing .
\*\* Множитель 1.2 взят от соседних моделей, для этих в таблице не указан.

### Рекомендация

**Claude на Bedrock: `eu-central-1`, профиль `eu.*`, режим хранения `none`.** Нулевое хранение включается без одобрения и блокирует неподходящие модели, данные не передаются поставщику модели, цена на уровне самых дешёвых. Основная модель — Haiku 5.5, запасная — Haiku 4.5 (доступ открыт). Качество чтения украинских и польских справок **не измерено**.

---

## B3. Прививки и осмотры — Украина

### Календарь прививок — подтверждено

Наказ МОЗ від 16.09.2011 **№ 595**, Мін'юст 10.10.2011 № 1159/19897. Календар у редакції № 551 від 11.08.2014, зі змінами № 947 (18.05.2018), № 396 (05.03.2025), № 1722 (14.11.2025), № 1849 (04.12.2025). **Редакція від 01.01.2026**, действует на дату проверки.
URL: https://zakon.rada.gov.ua/laws/show/z1159-11 ; страница МОЗ: https://moz.gov.ua/uk/kalendar-profilaktichnih-scheplen

`calendarVersion = UA-2026-01-01`. Все строки: обязательные по возрасту, за счёт госбюджета (розділ II, глава 1, пункт 1, таблиця 1).

| Код | Болезнь / вакцина | Доза | Возраст | Примечание |
|---|---|---|---|---|
| UA-BCG-1 | Туберкулёз / БЦЖ | 1 | 2 доби | "через 24 години від народження до виписки" |
| UA-HEPB-1 | Гепатит B | 1 | 2 мес | |
| UA-HEPB-2 | Гепатит B | 2 | 4 мес | |
| UA-HEPB-3 | Гепатит B | 3 | 6 мес | |
| UA-HEPB-4 | Гепатит B | 4 | 18 мес | |
| UA-DTP-1 | Коклюш, дифтерия, столбняк / АКДП, АаКДП | 1 | 2 мес | |
| UA-DTP-2 | то же | 2 | 4 мес | |
| UA-DTP-3 | то же | 3 | 6 мес | |
| UA-DTP-4 | то же | 4 | 18 мес | |
| UA-DT-6Y | Дифтерия, столбняк / АДП | ревакцинация | 6 лет | |
| UA-TD-16Y | Дифтерия, столбняк / АДП-М | ревакцинация | 16 лет | далее в 26 лет и каждые 10 лет |
| UA-IPV-1 | Полиомиелит / ІПВ | 1 | 2 мес | |
| UA-IPV-2 | ІПВ | 2 | 4 мес | |
| UA-IPV-3 | ІПВ | 3 | 6 мес | |
| UA-IPV-4 | ІПВ | 4 | 18 мес | |
| UA-IPV-5 | ІПВ | 5 | 6 лет | |
| UA-HIB-1 | Hib | 1 | 2 мес | |
| UA-HIB-2 | Hib | 2 | 4 мес | |
| UA-HIB-3 | Hib | 3 | 6 мес | |
| UA-HIB-4 | Hib | 4 | 18 мес | |
| UA-MMR-1 | Корь, паротит, краснуха | 1 | 12 мес | |
| UA-MMR-2 | Корь, паротит, краснуха | 2 | **4 года** | |
| UA-HPV-1 | ВПЧ, **только девочки** | 1 (единственная) | 12 лет – 13 лет 11 мес 29 дней | с 2026-01-01; при иммунодефиците 3 дозы |

- **Дозы гепатита B при рождении нет.** Исключение — дети группы риска: "0 (1-а доба, 0-а доза) - 2 місяці - 4 місяці - 6 місяців". Для них календарь вести вручную.
- С 2027-01-01 пропущенную прививку от ВПЧ девочкам делают до 14 лет 11 мес 29 дней. На плановый возраст это не влияет.
- Дети, начавшие по старому календарю (гепатит B при рождении, КПК в 6 лет): переходные правила МОЗ подробно не разбирались. Не помечать их дозы ошибкой.

**Рекомендуемые, не за счёт госбюджета** (таблица 2). Точную дату не вычислять: приказ часто отсылает к инструкции препарата.

| Код | Прививка | С какого возраста | Схема |
|---|---|---|---|
| UA-REC-PCV | Пневмококк | 6 нед | по инструкции |
| UA-REC-ROTA | Ротавирус | 6 нед | 2 или 3 дозы; предел 24 или 32 нед по вакцине |
| UA-REC-MEN | Менингококк | по инструкции | по инструкции |
| UA-REC-VAR | Ветрянка | 9 мес | 2 дозы, интервал от 6 нед |
| UA-REC-FLU | Грипп | 6 мес | ежегодно; до 9 лет впервые — 2 дозы через 4 нед |
| UA-REC-HEPA | Гепатит A | 12 мес | 2 дозы, интервал от 6 мес |
| UA-REC-TBE | Клещевой энцефалит | 12 мес | 3 дозы и ревакцинации |
| UA-REC-HPV | ВПЧ, включая мальчиков | 9 лет | 1 доза |
| UA-REC-PERT | Коклюшный компонент | 6 и 16 лет | вместо АДП / АДП-М |

Включение пневмококка в обязательные: есть только рекомендация НТГЕІ № 27-07/2026-2 от 27.07.2026. Приказ не найден. **Не подтверждено**, не сеять.

### Осмотры — подтверждено

Наказ МОЗ від 03.12.2024 **№ 2003** (зі змінами № 2146 від 25.12.2024), чинний з 21.01.2025.

| Код | Возраст | Кто | Источник |
|---|---|---|---|
| UA-CHK-2M, 4M, 6M, 9M, 12M, 18M | 2, 4, 6, 9, 12, 18 мес | врач | https://zakon.rada.gov.ua/laws/show/z1936-24 (№ 1936/43281) |
| UA-CHK-2Y, 3Y | 2 и 3 года | врач | там же |
| UA-CHK-4Y … 17Y | каждый год, 4–17 лет | врач | https://zakon.rada.gov.ua/laws/show/z1937-24 (№ 1937/43282): "Медичні огляди дітей проводяться щороку" |
| UA-DENT-5Y, 10Y, 14Y | 5, 10, 14 лет | стоматолог | там же |

Визиты медсестры (3–7 дней, затем 1, 1.5, 2, 3, 4, 5, 6, 11, 18 мес) по умолчанию не напоминать: домашние могут не проводиться в военное положение.

---

## B3. Прививки и осмотры — Польша

### Две версии календаря — подтверждено

| Версия | Документ | Действует | URL |
|---|---|---|---|
| `PL-PSO-2026` | Komunikat GIS z 31.10.2025, Dz. Urz. Min. Zdr. 2025 poz. 85 | до 2026-12-31 | https://dziennikmz.mz.gov.pl/DUM_MZ/2025/85/oryginal/akt.pdf |
| `PL-PSO-2027` | Komunikat GIS z 28.10.2026, Dz. Urz. Min. Zdr. 2026 poz. 77 | с 2027-01-01 | https://www.gov.pl/attachment/90ca02b3-dcf8-400a-bb9e-3cf2b7ff9132 |

**PSO 2027 уже опубликован и начнёт действовать через 9 дней.**

**Счёт возраста** (2027, cz. IV pkt 6): "określony w części I. A PSO wiek dziecka należy rozumieć jak w przykładzie: dziecko, które ukończyło 5 lat jest w 6. roku życia". «6. rok życia» = от 5 лет 0 мес до 5 лет 11 мес. Для месяцев так же: «13.–15. miesiąc» — "od ukończenia 12. miesiąca życia".

### PSO 2027, базовый вариант (cz. I.A) — обязательные

Колонка «Окно» — вывод: полные недели (н), месяцы (м), годы (л); правая граница не включается.

| Код | Болезнь / вакцина | Доза | Возраст в документе | Окно |
|---|---|---|---|---|
| PL27-BCG-1 | Gruźlica / BCG | 1 | od 1. doby życia do wypisu ze szpitala | 0 – выписка |
| PL27-HBV-1 | WZW B | 1 | od 1. doby życia do wypisu ze szpitala | 0 – выписка |
| PL27-HBV-2 | WZW B | 2 | 2. miesiąc (od ukończenia 6. tygodnia) | 6н – 2м |
| PL27-HBV-3 | WZW B | 3 | 7. miesiąc (po 5 miesiącach od drugiej dawki) | 6м – 7м |
| PL27-RV-1 | Rotawirusy | 1 | 2. miesiąc (od ukończenia 6. tygodnia) | 6н – 2м |
| PL27-RV-2 | Rotawirusy | 2 | 4. miesiąc (po 4 tygodniach od pierwszej) | 3м – 4м |
| PL27-RV-3 | Rotawirusy, только схема из 3 доз | 3 | 5.–6. miesiąc (po 4 tygodniach od drugiej) | 4м – 6м |
| PL27-DTP-1 | Błonica, tężec, krztusiec / DTP | 1 | 2. miesiąc (od ukończenia 6. tygodnia) | 6н – 2м |
| PL27-DTP-2 | DTP | 2 | 4. miesiąc (od ukończenia 12. tygodnia, po 8 tyg.) | 12н – 4м |
| PL27-DTP-3 | DTP | 3 | 6. miesiąc (po 8 tyg. od drugiej) | 5м – 6м |
| PL27-DTP-4 | DTP | 4 | 16.–18. miesiąc | 15м – 18м |
| PL27-HIB-1 | Hib | 1 | 2. miesiąc | 6н – 2м |
| PL27-HIB-2 | Hib | 2 | 4. miesiąc | 12н – 4м |
| PL27-HIB-3 | Hib | 3 | 6. miesiąc | 5м – 6м |
| PL27-HIB-4 | Hib | 4 | 16.–18. miesiąc | 15м – 18м |
| PL27-PCV-1 | Pneumokoki | 1 | 2. miesiąc | 6н – 2м |
| PL27-PCV-2 | Pneumokoki | 2 | 4. miesiąc | 12н – 4м |
| PL27-PCV-3 | Pneumokoki | 3 | 13.–15. miesiąc (co najmniej 6 mies. od drugiej) | 12м – 15м |
| PL27-IPV-1 | Poliomyelitis / IPV | 1 | 4. miesiąc (od ukończenia 12. tygodnia) | 12н – 4м |
| PL27-IPV-2 | IPV | 2 | 6. miesiąc (po 8 tyg. od pierwszej) | 5м – 6м |
| PL27-IPV-3 | IPV | 3 | 16.–18. miesiąc | 15м – 18м |
| PL27-MMR-1 | Odra, świnka, różyczka | 1 | 13.–15. miesiąc | 12м – 15м |
| PL27-DTAP-B1 | DTaP | ревакцинация 1 | 6. rok życia | 5л – 6л |
| PL27-IPV-B1 | IPV | ревакцинация 1 | 6. rok życia | 5л – 6л |
| PL27-MMR-2 | Odra, świnka, różyczka | 2 | 6. rok życia | 5л – 6л |
| PL27-TDAP-B2 | Tdap | ревакцинация 2 | 14. rok życia | 13л – 14л |
| PL27-TD-B3 | Td | ревакцинация 3 | 19. rok życia | 18л – 19л |

Ветрянка обязательна только для групп риска (cz. I.B): общим напоминанием не ставить.

### PSO 2027, варианты с комбинированными вакцинами

Заменяют строки до 2 лет; BCG и всё с 6. roku życia — как в базовом. Обязательность та же.

| Код | Вакцина | Доза | 5w1, вариант A.1 (`PL27-5W1-…`) | 6w1, вариант A.2 (`PL27-6W1-…`) |
|---|---|---|---|---|
| …-COMBO-1 | комбинированная | 1 | 2. miesiąc (6н – 2м) | 2. miesiąc (6н – 2м) |
| …-COMBO-2 | комбинированная | 2 | 4. miesiąc (12н – 4м) | 4. miesiąc (12н – 4м) |
| …-COMBO-3 | комбинированная | 3 | 6.–7. miesiąc (5м – 7м) | 5.–6. miesiąc (4м – 6м) |
| …-COMBO-4 | комбинированная | 4 | 16.–18. miesiąc (15м – 18м) | 16.–18. miesiąc, не ранее 6 мес после предыдущей (15м – 18м) |
| …-HBV-1 | WZW B отдельно | 1 | при рождении | при рождении |
| …-HBV-2 | WZW B отдельно | 2 | 2. miesiąc (6н – 2м) | нет, входит в 6w1 |
| …-HBV-3 | WZW B отдельно | 3 | 6.–7. miesiąc (5м – 7м) | нет, входит в 6w1 |
| …-RV-1 | Rotawirusy | 1 | 2. miesiąc (6н – 2м) | 2. miesiąc (6н – 2м) |
| …-RV-2 | Rotawirusy | 2 | 4. miesiąc (3м – 4м) | **3. miesiąc** (2м – 3м) |
| …-RV-3 | Rotawirusy, схема из 3 доз | 3 | 5.–6. miesiąc (4м – 6м) | **4. miesiąc** (3м – 4м) |
| …-PCV-1, 2, 3 | Pneumokoki | 1, 2, 3 | как в базовом | как в базовом |
| …-MMR-1 | MMR | 1 | как в базовом | как в базовом |

5w1 = DTaP-IPV-Hib; 6w1 = DTaP-IPV-Hib-HBV. В обоих вариантах IPV до 2 лет — 4 дозы, в базовом — 3.

### Чем отличается PSO 2026

Коды `PL26-…` строить копированием `PL27-…` с этими отличиями:

| Что | 2026 | 2027 |
|---|---|---|
| BCG и HBV-1 | "W ciągu 24 godzin po urodzeniu" | "Od 1. doby życia do wypisu ze szpitala" |
| DTP-2, HIB-2, PCV-2, COMBO-2 | od ukończenia **14.** tygodnia | od ukończenia **12.** tygodnia |
| HBV-3, базовый | 7. miesiąc | то же и "po 5 miesiącach od podania drugiej dawki" |
| Вариант A.3 (6w1, схема 2+1) | **есть**: 2. miesiąc, 3.–4., 12. miesiąc; PCV-3 в 16.–18. | планового варианта **нет**; cz. III.M допускает 2+1 «w indywidualnych przypadkach» как продолжение начатой схемы, по решению врача |
| Рекомендуемая ветрянка, интервал | не менее 4 недель | не менее 3 месяцев в кратком календаре; cz. III.J даёт иные интервалы по возрасту первой дозы |

**Вариант A.3 полностью** (сверено с текстом PSO 2026, стр. 10–11): RV-1, COMBO-1, PCV-1 — 2. miesiąc, od ukończenia 6. tygodnia; RV-2 — 3. miesiąc; COMBO-2 — 3.–4. miesiąc, po 8 tygodniach от первой (то есть не раньше 14 недель); PCV-2 — 4. miesiąc, od ukończenia 14. tygodnia; RV-3 — 4. miesiąc; COMBO-3 — 12. miesiąc, po ukończeniu 11. miesiąca; MMR-1 — 13.–15. miesiąc; PCV-3 — 16.–18. miesiąc.

Ребёнку, начавшему 2+1 в 2026 году, не показывать «пропущена третья доза»: оставить его вариант и предложить уточнить у врача.

### Рекомендуемые в Польше (2027, cz. II.A)

| Код | Прививка | Возраст | Схема |
|---|---|---|---|
| PL27-REC-FLU | Grypa | с 6 мес | ежегодно; впервые до 8 лет — 2 дозы через 4 нед |
| PL27-REC-COVID | COVID-19 | с 6 мес | по сообщениям MZ |
| PL27-REC-MEN | MenB / MenACWY | с 6 или 8 нед | по препарату |
| PL27-REC-VAR | Ospa wietrzna | с 9 мес | 2 дозы |
| PL27-REC-HEPA | WZW A | по препарату | 2 дозы через 6–12 мес |
| PL27-REC-TBE | KZM | по препарату | 3 дозы, ревакцинация каждые 3–5 лет |
| PL27-REC-HPV | HPV, оба пола | после 9 и до 14 полных лет | 2 дозы через 6–12 мес, бесплатно; 15–18 лет — 3 дозы |

### Bilanse zdrowia — подтверждено, кроме классов

Rozporządzenie MZ z 24.09.2013 (świadczenia gwarantowane POZ), t.j. Dz.U. 2023 poz. 1427, zał. 1 cz. III: https://api.sejm.gov.pl/eli/acts/DU/2023/1427/text.pdf ; zm. Dz.U. 2023 poz. 2226 i 2806, 2025 poz. 584.

| Код | Возраст в документе | Напоминание |
|---|---|---|
| PL-BIL-PATRONAZ | 1.–4. tydzień (patronaż) | 1–4 нед |
| PL-BIL-2-6M | 2.–6. miesiąc, вместе с прививками | по визитам |
| PL-BIL-9M, PL-BIL-12M | 9. i 12. miesiąc | 9 и 12 мес |
| PL-BIL-2Y, PL-BIL-4Y, PL-BIL-5Y | 2, 4, 5 lat | 2, 4, 5 лет; в 5 — только если ребёнок не проходит подготовку к школе |
| PL-BIL-PRE | roczne przygotowanie przedszkolne | около 6 лет |
| PL-BIL-K3 | klasa III szkoły podstawowej | около 9 лет |
| PL-BIL-G1 | klasa I gimnazjum | около 13 лет, **нужно подтверждение**: гимназий больше нет, текст не обновлён |
| PL-BIL-PP1, PL-BIL-PPL | pierwsza i ostatnia klasa szkoły ponadgimnazjalnej, до 19 лет | по классу, не по возрасту |

---

## B4. Украина: уведомление Уполномоченного — подтверждено, нужно

Закон № 2297-VI, ред. 14.06.2025: https://zakon.rada.gov.ua/laws/show/2297-17 ; наказ Уповноваженого 08.01.2014 № 1/02-14: https://zakon.rada.gov.ua/laws/show/v1_02715-14

- **Обязанность и срок**, ст. 9 ч. 1: "Володілець персональних даних повідомляє Уповноваженого про обробку персональних даних, яка становить особливий ризик для прав і свобод суб'єктів персональних даних, упродовж **тридцяти робочих днів з дня початку такої обробки**." Об изменениях — в течение "десяти робочих днів".
- **Категория:** п. 1.2 Порядка прямо называет "стан здоров'я".
- **Исключения**, п. 2.1: публичный реестр; объединения граждан в отношении своих членов; трудовые отношения. Наш случай не подходит ни под одно (вывод).
- **Ответственное лицо:** ст. 24 ч. 2 требует назначить его и сообщить Уполномоченному.
- **Основание обработки:** ст. 7 ч. 2 п. 1 — "однозначної згоди". Медицинское исключение (п. 6) — для медработников и лицензированных учреждений, не для нас.
- **Форма:** Додаток 1 к Порядку, на бумаге (вул. Інститутська 21/8, Київ, 01008) или электронно. О прекращении обработки тоже уведомляют.
- **Новый закон:** законопроект № 8153 принят в первом чтении 20.11.2024, статус «Готується на друге читання»: https://itd.rada.gov.ua/billInfo/Bills/Card/40707 . Не принят; действует закон 2297-VI.

---

## Не закрыто

1. Creem: согласие на категорию и название; относятся ли требования Gen AI к разбору справок.
2. Creem: порядок доставки не документирован.
3. Bedrock: доступ нашего аккаунта к Haiku 5.5 — только в консоли AWS.
4. Качество распознавания справок моделями — не измерено.
5. Польша: какой нынешний класс соответствует «klasa I gimnazjum».
6. Украина: переходные правила для детей, начавших по календарю до 2026 года.
7. Обе страны: перед публикацией сид-данные должен проверить врач.

## Последствия для реализации

**Оплата**
- Creem: доступ выдаёт `subscription.paid`, а не `active`. `expired` — приостановка, конечен только `canceled`.
- Дедупликация по `event.id` для обоих провайдеров. Устаревшее событие не должно откатывать состояние: сравнивать `created_at` / `event_timestamp_ms`, спорное — перечитывать через API.
- Ежедневная сверка подписок через API: повторы Creem кончаются через 24 часа.
- Подпись Creem проверять по сырому телу до разбора JSON. `product` и `customer` принимать строкой и объектом.
- При отмене всегда передавать `mode: scheduled`; `update_behavior` задавать явно.
- Для выручки брать валюту продукта; уплаченное покупателем — в `fx_*`.
- RevenueCat: `Authorization` и HMAC вместе; тариф Pro — в OWNER-QUEUE. `SANDBOX` не даёт прав в production.
- App User ID = UUID v4 пользователя; вход до покупки обязателен. Экран для `RECEIPT_ALREADY_IN_USE`.
- FakeCreem и FakeRevenueCat должны уметь повтор, неверный порядок и неизвестный тип события.

**Приложения и сайт**
- iOS: та же подписка доступна как IAP; никаких упоминаний сайта.
- Android: у страниц политики, помощи и аккаунта нужен вариант без навигации к тарифам.
- Сайт: видимый email поддержки, отмена прямо в кабинете.

**Прививки и осмотры**
- Календарь — версионированные данные: `country`, `calendarVersion`, `validFrom`, `validTo`, `variant`, `code`, `dose`, `windowFrom`, `windowTo`, `mandatory`, `sex`, `sourceUrl`.
- Сразу сеять `PL-PSO-2026` и `PL-PSO-2027` с переключением 2027-01-01 по Europe/Warsaw.
- Польше нужен вариант (базовый / 5w1 / 6w1; для 2026 ещё 6w1 2+1). Выбирает родитель, по умолчанию базовый с пометкой «уточните у врача».
- Хранить окно, а не одну дату. «N. rok życia» = N−1 полных лет; покрыть тестом.
- Украина: нет дозы гепатита B при рождении, КПК-2 в 4 года, ВПЧ только девочкам. Нужно поле пола; если не указан — показывать нейтрально.
- Записанные дозы не привязывать жёстко к коду: у части детей схема другая. Слова «просрочено» и «пропущено» не использовать.
- Рекомендуемые прививки — справочно, без вычисленных дат.

**Разбор справок**
- Адаптер Bedrock: `eu-central-1`, только `eu.*`; `global.*` запретить в IAM и в коде. При старте проверять режим `none`, иначе функция выключена.
- Журналирование вызовов Bedrock не включать; содержимое документов не писать в свои логи.
- В согласии и политике писать «обработка в странах ЕС», а не «во Франкфурте», и указать исключение для CSAM.
- Модель — через env; функция за флагом до измерения качества.

**Украина, право**
- В OWNER-QUEUE: уведомление в течение 30 рабочих дней с начала обработки и назначение ответственного лица.
- Согласие на данные о здоровье — отдельное и явное, с версией текста и временем.
