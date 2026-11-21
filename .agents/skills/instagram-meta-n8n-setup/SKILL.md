---
name: instagram-meta-n8n-setup
description: >-
  Complete step-by-step runbook to link an Instagram Professional account with a
  Facebook Page in Meta Business Suite, configure and verify instant Instagram DM
  webhooks and outbound replies in n8n, and activate both Instagram and Facebook
  Page webhook subscriptions (subscribed_apps) in Meta for Developers. Use this
  skill whenever the user asks to connect or troubleshoot an Instagram account
  with n8n and Meta for Developers.
---

# Instagram <-> Facebook Page <-> Meta for Developers <-> n8n Instant Webhook Runbook

Follow these exact steps in order whenever linking a new Instagram account to an n8n sales/chat workflow.

---

## Phase 1: Meta Business Suite — Facebook Page & Instagram Account Linking

1. **Prepare the Instagram Account (`instagram.com`)**:
   - Sign into the target Instagram account in Chrome.
   - Ensure the account is converted to a **Professional (Business)** account and is **Public** (not Private; Meta refuses token generation for private accounts).
   - *(Mobile App requirement)*: On the Instagram mobile app for this account, ensure **Settings → Messages and story replies → Message controls → Connected tools → Allow access to messages** is toggled **ON**.

2. **Create or Select a Facebook Page in Meta Business Suite**:
   - Open `https://business.facebook.com/latest/settings/pages?business_id=<BUSINESS_PORTFOLIO_ID>`.
   - If creating a new Page (`إضافة` → `إنشاء صفحة جديدة في فيسبوك`):
     - **Pitfall**: Meta rejects single-word generic Page names (e.g., `"Gecko"` fails with *"غير مسموح بأسماء الصفحات العامة جدًا"*). Always use a specific two-word name such as `"<Brand> Store"` or `"<Brand> Shop"`.
   - Record the **`<FB_PAGE_ID>`** once created.

3. **Add & Link the Instagram Account to the Business Portfolio & Facebook Page**:
   - Open `https://business.facebook.com/latest/settings/instagram_accounts?business_id=<BUSINESS_PORTFOLIO_ID>`.
   - Click **`إضافة` (`Add Instagram account`)** immediately before logging in.
     - **Pitfall**: Never reuse a stale OAuth/OIDC popup tab (>15–30 minutes old), or the callback fails with **`CSRF nonce is invalid`**. Always open a fresh `إضافة` popup after the Instagram account is already signed in on `instagram.com`.
   - During the Page ↔ Instagram connection wizard, ensure **"Allow access to Instagram messages in Inbox"** (`السماح بالوصول إلى رسائل Instagram في البريد الوارد`) is **checked (ON)**.
   - Confirm under **Pages → `<FB_PAGE_NAME>` → Connected Assets (`الأصول المرتبطة`)** that the Instagram account is linked, and record the **`<IG_BUSINESS_ID>`** (e.g., `17841462298740920`).

---

## Phase 2: n8n Workflow — GET Verification, POST Webhook, Echo Filter & Outbound Reply

Configure these nodes in the target n8n workflow and **publish (`publish_workflow`) before clicking Verify in Meta**:

1. **`استقبال تحقق إنستغرام (GET)` (`n8n-nodes-base.webhook`, v2.2)**:
   - `httpMethod`: `"GET"`
   - `path`: `"<WEBHOOK_PATH>"` (e.g., `"2b67b8f1-3688-49c9-a521-144ec09e312d"` or `"instagram-webhook"`)
   - `responseMode`: `"responseNode"`
   - Connect to **`تحقق رمز إنستغرام`** (`n8n-nodes-base.if`, v2.3):
     - Condition: `={{ $json.query['hub.mode'] === 'subscribe' && $json.query['hub.verify_token'] === '<VERIFY_TOKEN>' }}` is `true`.
     - **True branch** → **`رد تحدي إنستغرام (200)`** (`n8n-nodes-base.respondToWebhook`, v1.5):
       - `respondWith`: `"text"`, `responseBody`: `"={{ $json.query['hub.challenge'] }}"`, `options.responseCode`: `200`.
     - **False branch** → **`رفض تحقق إنستغرام (403)`** (`n8n-nodes-base.respondToWebhook`, v1.5):
       - `respondWith`: `"text"`, `responseBody`: `"Forbidden"`, `options.responseCode`: `403`.

2. **`استقبال رسائل إنستغرام (POST)` (`n8n-nodes-base.webhook`, v2.2)**:
   - `httpMethod`: `"POST"`
   - `path`: `"<WEBHOOK_PATH>"` (exact same path as the GET node)
   - `responseMode`: **`"responseNode"`**
     - **CRITICAL PITFALL**: If the workflow contains *any* `Respond to Webhook` nodes downstream, setting `responseMode: "onReceived"` causes n8n to crash on every incoming POST with `WorkflowConfigurationError: Unused Respond to Webhook node found in the workflow`. Always use `responseMode: "responseNode"` and ensure both branches of the filter reach a `Respond to Webhook` node!

3. **`هل رسالة إنستغرام فعلية؟` (`n8n-nodes-base.if`, v2.3)**:
   - Must accept **both** `object === 'instagram'` and `object === 'page'`.
   - Must accept **both** `entry[0].messaging[0]` (live DMs) and `entry[0].changes[0].value` (`field === 'messages'`, Meta dashboard test payloads).
   - Must reject `is_echo === true` and messages sent by `<IG_BUSINESS_ID>` or `<FB_PAGE_ID>` to prevent infinite self-reply loops:
   ```javascript
   ={{ (() => { const b = $json.body; if (!['instagram', 'page'].includes(b?.object)) return false; const ev = b?.entry?.[0]?.messaging?.[0] ?? (b?.entry?.[0]?.changes?.[0]?.field === 'messages' ? b?.entry?.[0]?.changes?.[0]?.value : null); return Boolean(ev?.sender?.id && ev?.message && ev?.message?.is_echo !== true && String(ev?.sender?.id) !== '<IG_BUSINESS_ID>' && String(ev?.sender?.id) !== '<FB_PAGE_ID>'); })() }}
   ```
   - **False branch** → **`رد تجاهل إنستغرام (200)`** (`n8n-nodes-base.respondToWebhook`, v1.5):
     - `respondWith`: `"json"`, `responseBody`: `"={{ { ok: true, ignored: true } }}"`, `options.responseCode`: `200`.
   - **True branch** → default store assignment (if multi-store) → **`توحيد الرسالة الواردة`**.

4. **Normalize Instagram Payload in `توحيد الرسالة الواردة` (`n8n-nodes-base.set`)**:
   - `sender_id`:
     ```javascript
     ={{ (() => { if ($json.message) return String($json.message.chat.id); if (['instagram', 'page'].includes($json.body?.object)) { const ev = $json.body?.entry?.[0]?.messaging?.[0] ?? ($json.body?.entry?.[0]?.changes?.[0]?.field === 'messages' ? $json.body?.entry?.[0]?.changes?.[0]?.value : null); return ev?.sender?.id ?? ""; } return $json.messages?.[0]?.from ?? $json.contacts?.[0]?.wa_id ?? $json.body?.sender_id ?? $json.sender_id ?? ""; })() }}
     ```
   - `message_text`:
     ```javascript
     ={{ (() => { if ($json.message) return $json.message.text ?? $json.message.caption ?? ""; if (['instagram', 'page'].includes($json.body?.object)) { const ev = $json.body?.entry?.[0]?.messaging?.[0] ?? ($json.body?.entry?.[0]?.changes?.[0]?.field === 'messages' ? $json.body?.entry?.[0]?.changes?.[0]?.value : null); return ev?.message?.text ?? ""; } if ($json.messages?.[0]) { const m = $json.messages[0]; return m.text?.body ?? m.image?.caption ?? m.video?.caption ?? m.document?.caption ?? m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? m.button?.text ?? ""; } return $json.body?.message_text ?? $json.message_text ?? ""; })() }}
     ```
   - `channel`:
     ```javascript
     ={{ $json.message ? "telegram" : (['instagram', 'page'].includes($json.body?.object) ? "instagram" : ($json.body?.channel ?? $json.channel ?? "whatsapp")) }}
     ```

5. **Outbound Instagram DM Reply Node (`إرسال رد نصي (إنستغرام)`, `n8n-nodes-base.httpRequest`, v4.2)**:
   - Route `channel === "instagram"` after the AI Agent to this node (before `حفظ بيانات الزبون`).
   - `method`: `"POST"`
   - `url`: `"https://graph.facebook.com/v27.0/<IG_BUSINESS_ID>/messages"`
   - `authentication`: `"genericCredentialType"`, `genericAuthType`: `"httpBearerAuth"` (using the System User Access Token credential).
   - `sendBody`: `true`, `contentType`: `"json"`, `specifyBody`: `"json"`
   - `jsonBody`:
     ```javascript
     ={{ JSON.stringify({ recipient: { id: $('تجهيز سياق الذكاء الاصطناعي').item.json.sender_id }, message: { text: $json.text_message } }) }}
     ```
   - Node settings: `onError: "continueRegularOutput"`, `retryOnFail: true`, `maxTries: 2`.

---

## Phase 3: Meta for Developers — Unified Login, Testers, Webhooks & Page `subscribed_apps`

1. **Link Business Portfolio & Add Products**:
   - In the Meta App (`https://developers.facebook.com/apps/<APP_ID>/`), add **`Instagram`** and **`Facebook Login for Business` (`تسجيل دخول فيسبوك للأعمال`)**.
   - Under **Instagram → API setup with Unified login**, select the Business Portfolio (`<BUSINESS_PORTFOLIO_ID>`).

2. **Add & Accept Instagram Testers (`الأدوار بالتطبيق` → `مُختبِر Instagram`)**:
   - Add the bot Instagram account AND any test sender Instagram accounts under `https://developers.facebook.com/apps/<APP_ID>/roles/roles/`.
   - Sign into each added Instagram account and accept the invitation at:
     `https://www.instagram.com/accounts/manage_access/?tab=tester`

3. **Generate Never-Expiring System User Token (`Unified Login Step 1 & Step 2`)**:
   - **Step 1 (`1. تكوين تطبيقك`)**: Create/select the `Facebook Login for Business` configuration (`System User Access Token (SUAT)`, `Never expires`).
   - **Step 2 (`2. إنشاء رموز الوصول`)**:
     - Toggle **`اشتراك Webhook` = `قيد التشغيل` (ON)** for `<IG_BUSINESS_ID>`.
     - Click **`إنشاء رمز` (`Generate Token`)**, authorize the Business Portfolio + Instagram account, and save the generated token (`EAAN8...`) in n8n as a **`Bearer Auth` (`httpBearerAuth`)** credential.

4. **Bind & Verify Webhooks (`Step 3` & `Webhooks` Sidebar for BOTH `Instagram` and `Page`)**:
   - Ensure the n8n workflow is **Published (`active: true`)**.
   - In **Webhooks** (`https://developers.facebook.com/apps/<APP_ID>/webhooks/`), configure **BOTH** the **`Instagram`** object and the **`Page`** object:
     - **Callback URL**: `https://<N8N_DOMAIN>/webhook/<WEBHOOK_PATH>`
     - **Verify Token**: `<VERIFY_TOKEN>`
     - Click **`تحقق وحفظ` (`Verify and save`)** and subscribe **`messages` (`v27.0`)** (`مشترِك`).

5. **CRITICAL STEP FOR INSTANT REAL-TIME WEBHOOKS — Subscribe the Facebook Page via `subscribed_apps`**:
   - Without subscribing `<FB_PAGE_ID>` via `/subscribed_apps`, Meta's Dashboard "Test" button works, and `/conversations` sees messages, **but live incoming DMs will NEVER trigger the webhook**!
   - Open **Graph API Explorer** (`https://developers.facebook.com/tools/explorer/`):
     1. Select **`تطبيق Meta`** = `<APP_NAME>`.
     2. Under **`الأذونات` (`Permissions`)**, select:
        - `pages_show_list`
        - `pages_manage_metadata`
        - `pages_messaging`
        - `pages_read_engagement`
        - `instagram_basic`
        - `instagram_manage_messages`
        - `business_management`
     3. Click **`Generate Access Token`** and approve the OAuth dialog selecting the Business Portfolio, `<FB_PAGE_NAME>`, and `<IG_USERNAME>`.
     4. Change the **`مستخدم أو صفحة` (`User or Page`)** dropdown to **`<FB_PAGE_NAME>`** (under `صفحة الوصول الرمزية`) so the token box loads the **Page Access Token**.
     5. Execute:
        ```text
        POST /v27.0/<FB_PAGE_ID>/subscribed_apps?subscribed_fields=messages,messaging_postbacks
        ```
        Verify it returns `{"success": true}`.
     6. Verify both subscriptions:
        - `GET /v27.0/<FB_PAGE_ID>/subscribed_apps` → must list `<APP_ID>` with `["messages", "messaging_postbacks"]`.
        - `GET /v27.0/<IG_BUSINESS_ID>/subscribed_apps` → must list `<APP_ID>` with `"messages"`.

6. **Enable Live Mode (`نشر`) for Real Webhook Delivery**:
   - Meta suppresses real webhook events (even from admins and testers) while the app is unpublished (*"لن يتم إرسال أي بيانات تشغيل، بما في ذلك بيانات مسؤولي التطبيق أو المطوّرين أو المختبرين، إلا بعد نشر التطبيق"*).
   - Toggle the top bar **`نشر` (`Live`)** switch **ON**.
   - Send a DM from an accepted **Instagram Tester** account to `<IG_USERNAME>` and confirm the instant `webhook` execution completes in n8n and replies in Instagram DMs!
