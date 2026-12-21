# DressApp Complete Technical User Manual

Comprehensive user manual and technical reference guide for the DressApp personal wardrobe ecosystem, styling engine, circular marketplace, and administration panels.

---

## 1. Overview & Technology Stack

DressApp is an AI-driven personal wardrobe manager, styling advisor, and circular marketplace. It helps users manage clothing items digitally, auto-crop and tag them, receive weather- and calendar-aware outfit recommendations, scan EU Digital Product Passports (DPP), and trade garments.

### Core Value Proposition
- **Digital Wardrobe Ingestion**: Snapshot or upload photo processing with automated background removal, clothing categorization, and attribute tag generation.
- **Outfit Planner**: Interactive carousel and slot-based outfit builder inside AI Stylist with weather, calendar, dress-code, and 1-tap AI Auto styling plus live harmony metrics.
- **3D Try-On Dressing Room & 3D View**: Interactive WebGL 3D studio for rotating, zooming, inspecting individual garments, toggling layers, and previewing layered outfits on your 3D avatar across Web and Mobile.
- **AI Virtual Stylist**: A conversational agent that contextually reviews your wardrobe, Google Calendar events, and local weather forecasts to suggest daily outfits.
- **Circular Marketplace**: Secure peer-to-peer buying, selling, swapping, and renting of clothes to reduce fast fashion waste.
- **Cost-Per-Wear (CPW) Analytics**: Insights into wardrobe capitalization value, utilization rates, and usage optimization.

### Technology Architecture
- **Backend Edge**: Python 3.11 with FastAPI, using asynchronous Motor drivers connected to a dedicated on-premises MongoDB 7.0 database on NVMe storage.
- **Frontend SPA & 3D Studio**: React 19 single-page application utilizing `useSyncExternalStore` custom stores (`stylistStore`, `dailySuggestionsStore`, `useOutfitStore`, `useClosetStore`, `useSuitcaseStore`), Tailwind CSS, Shadcn/UI primitives, Three.js / React Three Fiber 3D dressing room studio, and `react-i18next` supporting 13 locales.
- **State & Network Optimization**: In-flight request deduplication, 15-minute store caching, and `visibilitychange` tab revalidation yielding zero background GET requests when idle.
- **Local Machine Learning & Sizing**: CPU-local U2-Net (`rembg`) background matting, SegFormer-b2 clothing parsing, Fashion-CLIP embeddings, and ANSUR II physical body measurement regression model (`body_predictor.py`). Gemini vision models power automated clothing tagging across all tiers (with local fallback where configured).
- **Conversational STT/TTS**: Real-time client-side Web Speech recognition fallback, multimodal server-side Gemini modulations, and on-device offline Piper/Sherpa-ONNX engines.
- **External Integration Services**: OpenWeatherMap API for weather fetching, Google Calendar OAuth for daily schedule exports, OpenStreetMap (Nominatim) address autocomplete, and PayPal Subscriptions/Checkout REST APIs.

---

## 2. Prerequisites

### Host Environment Requirements
- **Hardware**: Minimum 8 GB RAM VPS (e.g., Hetzner CPX32 VPS hosting the production `dressapp.co`).
- **Dependencies**: Docker & Docker Compose stack (including on-premises MongoDB 7.0, backend, eyes inference server, frontend, and Caddy TLS termination).
- **Environment Variables**: API keys configuration (`GEMINI_API_KEY`, `EYES_API_TOKEN`, `DEEPGRAM_API_KEY`, `OPENWEATHER_API_KEY`, `PAYPAL_LIVE_CLIENT_ID/SECRET`, and Google Calendar OAuth tokens).

### User App Requirements
- **Web Browser**: Google Chrome or Apple Safari with WebGL enabled (required for smooth 3D Try-On Studio rendering and full voice feature compatibility).
- **Mobile App**: DressApp iOS or Android app with WebView graphics support for embedded 3D Try-On previews from the Outfit Planner.
- **Permissions**: Grant Camera permission (for clothing snapshots and QR scans) and Microphone permission (for voice conversation).
- **Zero-BYOK Platform Setup**: All plans (**Free**, **Manager**, and **Professional**) run on the same styling and vision service with no user-supplied API keys required.
- **Network**: Active internet connection for closet scanning and styling, with IndexedDB caching for offline catalog browsing.

---

## 3. Step-by-Step Instructions

### 3.1 Ingesting Garments (Adding Items)
INGESTION PARADIGMS: Photography, EU Product Passports, and Digital Commerce Receipts.

#### A. Interactive Camera, Mixed-Batch Upload & Automatic 3-Pipeline Routing
1. Navigate to the **Add Item** screen.
2. Select **Take Photo** (launches native mobile camera) or click **Upload Photos** (opens OS file chooser). You can upload multiple photos with mixed characteristics in a single batch (single items, full outfits on a person/mannequin, and unworn piles/clusters of garments) without choosing any manual pipeline tabs.
3. The client computes each image's SHA-256 and horizontal difference-hash (dHash) in-browser (~100-180ms) to check against your existing closet.
4. If a match is found, the **Duplicate Preflight Dialog** opens showing matching previews. Select **Skip** or **Add anyway**.
5. **Automatic 3-Pipeline Photo Routing**: For each accepted photo, `clothing_parser.py` inspects SegFormer semantic masks (`face_skin_ratio`, `anatomical_stack`, connected components) and automatically dispatches the photo to:
   - **`single` Pipeline**: Isolated single garment with studio alpha matting (`rembg` + SegFormer mask intersection).
   - **`multi` Pipeline**: Worn multi-garment outfit on a model or mannequin, extracting distinct upper/lower/outerwear/footwear/accessory crops.
   - **`mass` Pipeline**: Unworn garment clusters, flat-lay arrangements, or multiple items hanging on hooks (`parse_unworn_cluster`), separating disconnected components and running semantic-color watershed splitting while protecting printed graphics.
6. The server streams progressive NDJSON frames (`detect`, `field`, `item`, `done`) within seconds, allowing you to edit item details immediately while the backend completes tagging—including accurate **Sweatshirts & Hoodies** vs. **T-Shirt** classification and 60+ **Traditional & Cultural** attire terms across all 13 locales.
7. Verify auto-detected tags (color, fabric, fit, pattern, dress code, occasion). If the cutout shape is incorrect, change the **Category** dropdown; this triggers SegFormer to automatically re-crop the garment.
8. Click **Save** to paint the item in the closet grid immediately (~16ms) while background WebP thumbnail generation and optional studio photo completions conclude.

#### B. Scanning EU Digital Product Passports (DPP)
1. Tap the **Scan QR (DPP)** button on the Add Item page.
2. Grant camera permissions and align the QR code printed on the garment's retail label, or upload a saved QR screenshot.
3. The backend resolves the URL and executes SSRF safety checks (blocking private IP ranges).
4. The system scrapes the JSON-LD schemas to extract brand, materials composition, supply-chain trace, carbon footprint, and care guidelines.
5. Review the extracted data displayed in the green **Verified DPP Data** accordion panel and click **Save**.

#### C. Importing Digital Commerce Receipts
1. Open the **Digital Import** tab.
2. Choose a sub-mode: **Paste Text**, **Upload Image**, **Upload PDF**, or input a **Web Link**.
3. The backend uses multimodal vision models to extract transaction facts (brand, price, size, category).
4. Parsed fields are receipt-locked to protect them from future visual re-analysis. Click **Save** to confirm.

---

### 3.2 Conversational AI Virtual Stylist
Describe styling dilemmas and receive hands-free spoken outfit advice.

1. Navigate to the **AI Stylist** screen.
2. Click the microphone icon `[Microphone]` in the chat input bar.
3. Speak your request (e.g., "What top matches my beige trousers for a rainy outdoor lunch?").
4. If Web Speech is supported, your voice transcribes live in the input box. If not, the app records a WebM file and uploads it.
5. The backend processes your request through the styling service (with closet-rotation fallback if rate-limited).
6. The stylist checks your wardrobe history, local weather forecasts, and calendar events to build a styling proposal.
7. The stylist speaks the response using preselected voice profiles (`puck`, `aoede`, or `charon`).
8. Tap **Play reply** (or **Replay** in Hebrew mode) on the card to replay the voice audio.

---

### 3.3 Profile, Preferences, and Subsystem Dependencies
The Profile page serves as the core control panel for DressApp. Configuration fields directly impact the performance, routing, and behavior of downstream modules.

##### Accordion Section Dependencies & Rationale

1. **Photos & 3D Dynamic Avatar Stage (`AvatarViewer2D`, `DynamicAvatar` & `closetGarmentFitter`)**
   - **Why does it matter?**: Renders your visual identity across all try-on canvases using a dual-mode stage: a realistic 3D MB-Lab WebGL human mesh (`avatar_male_1.glb` & `avatar_female_1.glb`, with 2D Bezier SVG fallback) or a segmented real-body photo cutout.
   - **Subsystem Dependencies**: The 3D avatar morphs dynamically in a `200 x 450` orthographic canvas according to your height and body circumferences (`scaleY` decoupled from `scaleXZ`) and applies 8 realistic Monk skin tone swatches (`SkinTonePicker.jsx`). Photo cutouts are background-matted via local U2-Net (`rembg`) and downscaled in-browser to a maximum of 1280px at 82% quality to fit within MongoDB's 16MB document ceiling. Both the 48 pre-fitted onboarding items and user closet cutouts are mapped via `closetGarmentFitter.js` and live horizontal slice warping (`FittedGarmentLayer`) onto the 3D avatar's exact shoulders, outstretched arms, torso, A-stance legs, and spread feet. Click *Remove Photo* to instantly switch back to the 3D avatar.

2. **Style Profile (Modest rules, Dress code)**
   - **Why does it matter?**: It establishes personal boundaries for recommended outfits, preventing the AI from generating inappropriate style suggestions.
   - **Subsystem Dependencies**: The selected parameters (e.g., Modest clothing constraints) are fed directly into the styling prompts for Google Gemini 3.5 Flash-Lite, filtering matching wardrobe outputs before they are shown.

3. **Details (Name, Phone, Occupation)**
   - **Why does it matter?**: It customizes the communication tone and routes notification alerts.
   - **Subsystem Dependencies**: The user's name is dynamically parsed into emails and system-level pushes. The phone number serves as a fallback registry for scheduled alerts. The occupation parameter is fed to the stylist LLM and Trend Scout personalization ranker to customize proposals.

4. **Body Measurements & Sizing (ANSUR II Regression Model & Sizing Predictor)**
   - **Why does it matter?**: It eliminates sizing guesswork, allowing automatic retail size calculation, external retail size comparison, and accurate virtual layering.
   - **Subsystem Dependencies**: Entering 4 basic parameters (**Height**, **Weight**, **Waist**, **Foot Length**) triggers the scikit-learn ANSUR II regression model (`body_predictor.py`) to auto-predict 6 structural dimensions (*Shoulders*, *Chest*, *Hip*, *Sleeve*, *Inseam*, *Outseam*). 
     - **Deterministic Size Translation**: Once continuous measurements are predicted, the backend sizing engine dynamically converts them into retail clothing sizes: **Shirt Size** (XS-XXL based on chest), **Pants Size** (Waist in inches), **Shoe Size** (US Men/Women and EU standards based on foot length and gender), **Dress Size** (US 0-14+ based on chest, waist, and hips), and **Bra Size** (Band + Cup based on chest and estimated underbust).
     - **Auto-Population**: These recommended retail sizes are automatically populated in the *Detailed Edit Mode* fields inside the profile dashboard.
     - **Integrations**: Measurements are queried directly by the **Shopping Assistant** Chrome Extension content scripts to read size tables on partner websites (Zara, Asos) and recommend sizes.

5. **Lifestyle (Status, Sex)**
   - **Why does it matter?**: It tailors default recommendations and scores content algorithms.
   - **Subsystem Dependencies**: The sex selection directly affects the ranking logic of daily Trend Scout cards. If a news card category mismatches the user's sex, the algorithm applies a -2.0 score penalty, demoting it in the feed.

6. **Subscription Plans & Credits (Zero-BYOK & Credits)**
   - **Why does it matter?**: Governs closet item caps, daily credits, and monthly photo credits with no user API keys required.
   - **Subsystem Dependencies**: Free accounts include 10 daily credits and 5 one-time bonus photo credits; Manager and Professional plans unlock unlimited closet space, unlimited daily styling, and 100 monthly photo credits.

7. **Scheduler & Push (Frequency, daily alarm, style focus)**
   - **Why does it matter?**: It manages automatic daily style pushes.
   - **Subsystem Dependencies**: Activates `APScheduler` cron jobs on the FastAPI backend. Every morning, it triggers push notifications via `pywebpush` using the client's VAPID keys, matching the selected style focus parameters.

8. **Google Calendar (OAuth sync, export rules)**
   - **Why does it matter?**: It bridges your wardrobe directly with your real-world calendar events.
   - **Subsystem Dependencies**: Authenticates via Google OAuth. The scheduler queries your calendar to identify events, formats outfits, and pushes calendar events straight to your Google Calendar agenda.

9. **Location Services (GPS tracking, weather accuracy)**
   - **Why does it matter?**: It coordinates weather-appropriate suggestions and local transaction radius filters.
   - **Subsystem Dependencies**: Triggers `navigator.geolocation` reverse-geocoding. Coordinates are sent to OpenWeatherMap API to adjust the stylist recommendations (e.g., rainwear for downpours). It also calculates distances for local Marketplace listings and experts (e.g.,Lisbon radius checks).

10. **Voice & Language (Virtual stylist voice selection)**
    - **Why does it matter?**: It establishes text dictionary locales and voice modulations.
    - **Subsystem Dependencies**: Controls the active language for translations via `react-i18next`. The voice selection maps BCP-47 voice codes (e.g., `he-IL` or `ar-JO`) to client Web Speech synthesis voices or offline Piper TTS models.

11. **Invite Friends (Share payload API)**
    - **Why does it matter?**: It provides a viral loop for free closet expansion.
    - **Subsystem Dependencies**: Appends the referrer's MongoDB ID to the URL. New registrations dynamically query this ID and atomically increment the referrer's `closet_capacity_bonus` by +10 slots, modifying the limit guards in `closet.py`.

---

### 3.4 Wardrobe Insights Dashboard
Analyze wardrobe capitalization value, tracking garment utilization, and cost-per-wear parameters.

1. Navigate to **Wardrobe Insights**.
2. **Review Metrics**:
   - *Closet Worth*: Dynamic summation of purchase prices.
   - *Closet Utilization*: Percentage of closet garments worn at least once.
   - *Average Cost-per-Wear (CPW)*: Computed as `Price / Wear Count`.
3. **Distribution Graphs**: Toggle tabs to view Recharts visualizations:
   - *Color Palette*: Mapped hex codes distribution.
   - *Materials*: Fabric percentages distribution.
   - *Subcategories*: Mapped subcategories.
4. **Efficiency Leaderboard**: View the top 5 garments showing the lowest Cost-per-Wear scores.

---

### 3.5 Outfit Planner
Mix, match, layer, and review complete outfits using interactive carousels, smart filters, 1-tap AI auto-styling, and compatibility scoring.

1. Open **AI Stylist** and switch to the **Outfit Planner** tab (on mobile, open the Outfit Planner view directly).
2. **Set Context & Filters**:
   - Click **View 7-Day Planner** to inspect your weekly look calendar or enable the **Google Calendar** toggle in **Today's Agenda** to match outfits to today's events.
   - Filter available pieces by **Tag** or choose a dress code under **Style** (`All Styles`, `Casual`, `Smart-Casual`, `Business`, `Formal`, `Athletic`, `Traditional`). Local weather is loaded automatically to guide layering.
3. **Build Your Look Manually**:
   - Choose between **Separates (Top & Bottom)** or **Full Body (Dress / Jumpsuit / Sari)**. Switching modes locks the conflicting slots so you never mix incompatible pieces accidentally (click **Switch to this** anytime to change modes).
   - Swipe or scroll the horizontal category carousels (**Outerwear**, **Full Body**, **Top**, **Bottom**, **Footwear**, and **Accessories**), toggling optional **Outerwear** or **Accessories** on or off as needed.
   - Tap any centered item on Web to open a quick detail card, or on Mobile use the **Lock** icon on a slot to pin favorite garments while changing other slots.
4. **Use 1-Tap AI Auto-Styling**: Tap **Auto** (uses 1 AI credit) to spin the carousels and generate a weather- and calendar-aware look tailored to your closet, complete with **Stylist's Advice** explaining why the combination works.
5. **Check Layering & Preview on Avatar**:
   - Review any live **Needs Attention** thermal or layering conflict notice and tap a suggested replacement chip for an instant swap, or tap **Save Anyway**.
   - In the planner preview below, inspect the 2D avatar canvas—when an outfit includes outerwear over a top, side-by-side **With Outerwear** and **Without Outerwear** canvases appear automatically. Tap any garment on the avatar to jump straight to its details.
6. **Review Harmony & Metrics**: Open **Pieces** to see every garment in the look, or switch to **Metrics** to view visual progress bars and percentage scores across 6 criteria:
   - *Color Harmony* (color coordination)
   - *Pattern Compatibility* (pattern balance)
   - *Body Fitting* (size & silhouette matching)
   - *Weather Match* (temperature & season suitability)
   - *Event Match* (occasion appropriateness)
   - *Location Match* (dress-code & modesty suitability)
7. **Save, Edit, Share, or Preview in 3D**: Tap **Save Outfit** to store a new look, use **Share** to send it, or tap **3D Try-On** to preview it in 3D.
8. **Editing a Daily Look or Saved Outfit**: Open any **Daily Look** or saved outfit in **AI Stylist** and tap **Edit**. You can update the name and description, tap **Add Item** to append pieces from your closet (multiple items in the same layer are allowed for cold-weather layering, and items already in the outfit are disabled), or remove pieces with **×** or **Remove Selected** (keeping at least 1 item). Changes preview live on your avatar until you tap **Save** (or **Cancel** to discard). To swap pieces instead, circle them and tap **Swap Selected** so **Outfit Planner** opens only those layers with your draft intact. Swipe to pick replacements, tap **Show all layers** to edit other rows too (**Focus selected** narrows back down), then tap **Update Daily Look** or **Update Outfit** to save in place (0 extra credits) or **Save as New** to keep a copy.

---

### 3.6 3D Try-On Dressing Room & 3D View
Inspect individual garments in standalone 3D or preview complete layered outfits on an interactive, customizable 3D avatar.

1. **Open 3D Try-On or 3D View**:
   - **Full Outfit 3D Try-On**: Tap **3D Try-On** inside the Outfit Planner, Saved Outfits, AI Stylist outfit cards, or the **3D Dressing Room** button in your **Closet** or **Add Item** preview screen (and on Mobile inside the Outfit Planner preview).
   - **Standalone Item 3D View**: Open any item's detail page and tap **3D View** to inspect the garment by itself in 3D right away—no avatar download required. Tap **Show Avatar** inside the studio anytime if you want to see how it fits on your 3D model, or **Garment Only** to hide the avatar again.
2. **Navigate the 3D Studio**:
   - Drag anywhere on the canvas to rotate 360°, pinch or scroll to zoom, and use the preset camera buttons (**Full Body**, **Upper Body**, **Lower Body**, **Side view**, **Back view**, **360° Rotate**, and **Reset**) to frame every angle.
3. **Customize Fit, Layers & Garment States**:
   - Open the collapsible **Outfit Layers** drawer to see stacked garments in physical dressing order (innerwear through outerwear and accessories). Click any layer's **Eye** icon to temporarily hide/show it, or click the garment row to open its item details.
   - Toggle contextual garment controls that appear automatically when relevant: **Hood On / Hood Off** (hoodies and hooded coats), **Collar Open / Collar Buttoned** (collared shirts), and **Full Bandana / Folded Band** (bandanas and headbands).
   - If the outfit has a layering conflict, toggle **Needs Attention** to highlight the affected piece directly in 3D.
4. **Multi-Angle Photos & Layering Realism**:
   - Garments grouped with front, back, and side photos via **Item Groups** render true multi-angle fabric textures in 3D; single-photo garments smoothly synthesize matching back textures automatically.
   - Heeled shoes naturally adjust avatar posture and height, while hats, hijabs, hoods, gloves, and closed footwear smoothly tuck overlapping hair or limb geometry to prevent visual poke-through.

---

### 3.7 Suitcase Assistant
Organize your packing requirements for trips without overpacking.

1. Go to the **Suitcase** page and fill out the Trip Context form (destination, start/end dates, trip category, calendar events).
2. The AI generates a customized packing list and daily outfits based on trip duration and weather forecasts.
3. Review the packing progress. If an important item is missing (e.g., umbrella for rain, swimwear for beach), the system alerts you and suggests matches from the marketplace or local stores.
4. Use the integrated chat box to refine suggestions (e.g., "Change day 2 to casual evening wear"). The assistant edits the suitcase while preserving the rest of the list.
5. Tap **Approve Suitcase** to finalize your plan.

---

### 3.8 Scheduler & Push Reminders
Set daily styling alerts to receive outfit recommendations automatically.

1. Open **Profile** and go to **Scheduler & Push**.
2. Toggle notifications, set a daily notification time, weekday frequency, and styling focus theme.
3. Every morning, the background cron task (`APScheduler`) checks weather forecasts and sends a push notification.
4. Tap the notification on your device (or view the web app's Notification Center) to open a proposal dialog displaying 3 styled suggestions.
5. Save a suggestion directly to your **Wardrobe Diary**, or tap **Edit** on a **Daily Look** to update its details or swap selected items in **Outfit Planner** at zero extra credit cost.

---

### 3.9 Marketplace (Resale, Renting, Swapping, Gifting)
Engage in the peer-to-peer circular fashion marketplace.

- **Create a Listing**: Open an item's detail page, select **Edit Intent**, and choose a non-private intent:
  - *For Sale*: Input list price and currency (detects your default currency via regional locale preferences).
  - *Rent*: Set daily rental tariff and borrowing conditions.
  - *Swap*: Mark item open for trade.
  - *Donate*: Publish item for free.
- **State Synchronization**: Listings propagate to the feed automatically. The client uses `useSyncExternalStore` and IndexedDB caching to load search parameters with zero-latency.
- **Try-On Sandbox (Style with my Wardrobe)**: Renters/buyers can inspect fit/size compatibility and open the **Style Sandbox** on any listing:
  - *Manual 2D Outfit Canvas Preview*: Pair the listing with your own closet items across Base Layer, Outerwear, Bottoms, and Shoes directly on the live 2D avatar canvas (**0 AI credits** on Free, Manager, and Professional plans).
  - *Complete The Look (AI)*: Generates 3 complete head-to-toe looks grounded in DressApp's fashion rules RAG knowledge base (weather, formality, modesty, gender, layering, and color harmony) with locked listing/manual anchors (**3 daily AI credits** on Free — 1 per suggestion, never photo/reconstruction credits; unlimited on Manager and Professional).
- **Transactional Checkout**:
  - *Purchasing/Renting*: Complete transaction via integrated PayPal buttons. Captured webhooks notify the seller, flip listing state to sold/rented, and log transactions in the ledger minus the 7% platform fee.
  - *Bartering (Swapping)*: Prospective swappers propose trades. Lister receives confirmation emails to accept or decline.

---

### 3.10 Admin Panel Dashboard
System liveness validation, financial bookkeeping, and user account management.

1. Navigate to `/admin` (available to administrator roles).
2. **Overview**: Audit Gross Volumes and Platform Fee income summaries. Inspect the **Provider Activity Table** to view downstream liveness statistics (Gemini API, weather service latency, and error rates).
3. **Providers**: Click **Verify Key** to send a direct ping to the Gemini API. Toggle the **Eyes Vision Override** switch to route image analysis between the default Gemini endpoint and the on-premises `dressapp-eyes` (`Qwen 2.5 VL 3B`) container.
4. **Users**: View active credits, roles, and lifetime payments. Use direct actions to Promote or Demote users.
5. **Listings**: View listing states and toggle active flags to suspend fraudulent items.

---

## 4. Expected Results

- **Ingestion**: Items immediately populate the closet grid (~16ms). Background cutouts render clean, transparent PNG results.
- **DPP Verified Badge**: Scanning valid passports displays the green information card with sustainability details.
- **Outfit Planner**: Switching between Separates and Full Body locks conflicting slots cleanly, **Auto** spins carousels with AI styling advice, dual **With / Without Outerwear** avatar canvases appear alongside 6 percentage metrics, and **Daily Look** piece swaps save in place (`Daily suggestion updated!`).
- **3D Try-On & 3D View**: Standalone **3D View** opens directly on the garment without waiting for the avatar mesh, while **3D Try-On** renders layered garments in physical order with smooth 360° rotation, working Hood/Collar/Layer toggles, and multi-angle group textures.
- **Voice Response**: Virtual Stylist text outputs play spoken audio automatically with a visible waveform indicator.
- **Subscriptions**: Upgrading to a Manager or Professional plan immediately removes the closet capacity limit warning.

---

## 5. Troubleshooting

### HTTP 402 Payment Required
- **Problem**: Ingestion blocked. You have reached the baseline limit of 100 closet items (or up to 150 items with referral bonuses).
- **Solution**: Go to the **Pricing page** (`/pricing`) and subscribe to the Manager or Professional plan, or share your invite link to get +10 slots per registration (up to 150 items max).

### SSRF Blocked / DNS Error on DPP
- **Problem**: Scanned QR passport URL fails to parse.
- **Solution**: The parser blocks private IP addresses (e.g. `127.0.0.1`, `192.168.x.x`) to protect internal servers. Ensure QR codes point to public domains.

### Camera / Microphone Permission Denied
- **Problem**: Capture/scan viewport displays an 'X' error screen, or voice typing fails.
- **Solution**: Open browser permissions, enable Camera and Microphone access for the domain, and reload.

### Stylist Chat Failure / Rate Limits
- **Problem**: Chat shows errors or freezes.
- **Solution**: The server catches Gemini `429` rate limits and falls back to a rule-based closet selection algorithm. Verify your internet connection.

### 3D Studio Blank Screen or Context Loss
- **Problem**: The 3D dressing room turns blank after switching browser tabs, locking the phone, or hitting graphics memory limits.
- **Solution**: Wait briefly for the automatic **Restoring 3D Studio…** recovery banner to reload the WebGL scene. On Mobile, tap **Retry** inside the 3D modal or tap **Switch to 2D** to return to the 2D avatar preview immediately. Confirm hardware acceleration / WebGL is enabled in your browser settings.

### Out of Memory (OOM) VPS Spikes
- **Problem**: CPU/RAM peaks during upload processes.
- **Solution**: Ingestion utilizes sequential queue locks for batches >5 items. Ensure the server has at least 4 GB RAM.

---

## 6. Limitations

- **Browser Web Speech APIs**: Native Speech-to-Text translation is restricted to Chrome and Safari; other browsers fall back to standard text input.
- **WebGL Requirement for 3D Studio**: Both Web and Mobile 3D previews require WebGL-capable hardware/browsers; older devices without WebGL support should use the 2D Outfit Planner preview.
- **Single-Photo 3D Back Textures**: If an item has only one front photo (and no linked **Item Group** back/side photos), the 3D engine automatically synthesizes a clean back texture from the front fabric rather than showing photographed back prints.
- **Mobile 3D Entry Point**: On the mobile app, **3D Try-On** opens from the Outfit Planner preview; standalone **3D View** on individual item detail screens is currently available on Web.
- **Daily Look Credits**: Generating a brand-new daily suggestion uses 1 credit on the Free plan, while swapping individual pieces manually with **Edit** uses 0 extra credits.
- **Offline Client Modulations**: Mobile offline Piper ONNX speech synthesis uses fewer voice profiles than the server-side Gemini audio modal.
- **Image Size Constraints**: Avatar and profile uploads are compressed locally in the browser to 82% quality to fit within the 16MB MongoDB document boundary.
- **Receipt Parsing Scope**: Highly blurred, distorted, or handwritten receipts may fail data extraction.
