# Sticky Wings PH: online ordering

A mobile-first ordering page for Sticky Wings PH (Orani, Bataan). Orders are sent to the store's Facebook Messenger, and the store also keeps its own copy of every order: the **Orders** card on the store page lists them all, with the total and a copy of the message.

- **Customers** open the link (from Facebook, Messenger, or their home screen) and land on the menu. They pick wings, sizes and flavors into a cart. At checkout they add their name, mobile number and address once (saved on their phone for next time), choose delivery or pickup and Cash or GCash, and the page works out the **delivery fee and the total** by itself. **Send order on Messenger** opens the store's Messenger chat with the whole order written in the message (items, sauces, notes, subtotal, delivery fee and distance, total, payment, name, number, address, landmark and map pin). The customer taps Send there, and the store confirms in Messenger. The order is also copied, in case Messenger leaves the message box empty.
- **Returning customers** see **Your usual?** at the top of the menu and a **Past orders** list (orders sent from their phone) with **Order again**. Anything sold out is skipped and named.
- **Add to Home Screen.** The site is an installable web app (PWA). Android shows an "Add" button. iPhone gets step-by-step instructions. People inside the Facebook or Messenger browser are told to open it in Chrome or Safari first.
- **The store page** (`/admin/`, PIN) opens or closes ordering, shows **every order** sent from the ordering page (New, Done, Cancelled, with a copy of the Messenger message and the total the store worked out itself), edits the **menu** (categories, foods, sizes, prices, sauces), marks items or flavors sold out, adds photos, and picks the ordering page design. Customers still send their order in Messenger, and the store confirms it there.

## Delivery fee

- **₱40 for the first 2 km, then ₱10 for every started km after that** (2.3 km is ₱50, 5 km is ₱70). **No delivery beyond 20 km:** the customer is offered pickup instead.
- **Distance** is measured from the store's map pin to the customer:
  - from their **location pin** when they share it ("Use my location", best when they are at the delivery address): exact;
  - otherwise from the **centre of their barangay** (Orani's 29 barangays) or of their **town** (Samal, Abucay, Hermosa, Balanga, Pilar, Dinalupihan…), and the message says it is an estimate.
  - Roads are not straight, so the straight-line distance is multiplied by 1.3.
- An Orani address must use one of the 29 barangays (the form suggests them), so a fee can always be worked out.
- All of it is in `config/store.json`:
  - `"location"`: **the store's map pin. It is now Orani town centre: set the shop's exact spot** (in Google Maps, press and hold on the shop and copy the two numbers). The store page and the server log remind you until you do.
  - `"delivery"`: `firstKm` 2, `firstFee` 40, `perKm` 10, `maxKm` 20, `roadFactor` 1.3.
  - `"places"`: the centres of Orani's barangays and of nearby towns, from PhilAtlas. Add a town you deliver to with its latitude and longitude.
- The fee rules and the message are in one shared file, `public/shared/delivery.js`, used by all three designs, so every design works out the same total and sends the same message.

No build step and one dependency (Express). Scripts and styles are sent gzipped using Node's built-in zlib.

## Three designs: pick one

The customer page comes in three designs. All use the same menu, prices, delivery fees, Messenger order and store page:

| | **Honey Drip** (`honey`) | **Sauce Lab** (`lab`) | **Kitchen Ticket** (`ticket`) |
|---|---|---|---|
| Look | Light cream, dark-brown header with a honey drip | Dark brown and black, glowing honey and sauce accents | White paper on kraft, thick ink outlines, tomato red and highlighter yellow |
| Ordering | Scrolling menu, pop-up sheet for size and sauces, one checkout page | Build-your-box in steps, tray tab, slide to order | Scrolling menu, a full page with a sauce punch card, a Ticket tab with your total, receipt-style checkout |
| Fun bits | Sauce-colored glaze preview, "Surprise me" flavor shuffle, drumstick flies into the cart, confetti | Box fills with sauce colors, sauce wheel, heat meter, slide-to-order, animated status scenes | Sauces stamp into punch-card slots, a paper slip hops into the Ticket tab, an ink stamp for every order step, paper confetti |

Open **`/designs/`** to try all three side by side, read each one's rater scorecard, give your own rating, and make one live. Making a design live asks for the store PIN. You can also switch from the store page (Menu & sold out → Ordering page design), or set `"design": "lab"` in `config/store.json`. The choice made on `/designs/` wins over the config file. **The live design is Kitchen Ticket** (`"design": "ticket"` in `config/store.json` and in the saved state).

- `/?design=honey`, `/?design=lab` or `/?design=ticket` previews a design without changing what customers see.
- Customers keep their saved details, cart and orders when you switch, because all designs store them the same way.
- The home-screen app follows the live design: the manifest colors and install screenshots (`public/icons/screens/<design>-*.png`) switch with it, and the service worker caches whichever design is live.
- Once you've settled on one, you can delete the others: for Sauce Lab, delete `public/lab/` and its screenshots and remove `lab` from `DESIGNS` in `server.js`; for Kitchen Ticket, delete `public/ticket/` (and `ticket-*` in `public/icons/screens/` and `public/icons/splash/`) and remove `ticket` the same way. Honey Drip is the built-in default, so removing it takes a few more edits in `server.js`: ask before removing it. Either way keep `public/styles.css`, which the store page uses.

## Run it

```bash
npm install
cp .env.example .env      # then set ADMIN_PIN (and Supabase / ImageKit keys if you have them)
npm start
```

- Customer page: http://localhost:8080/
- Store page: http://localhost:8080/admin/ (log in with the `ADMIN_PIN`)

`npm start` reads settings from `.env` (a small loader in `lib/env.js`; nothing already set in the environment is overwritten).

The server also prints a Wi-Fi address so you can open it on a phone on the same network. Phones only offer **Add to Home Screen as an app** over HTTPS, so test installing on the deployed site (or through an HTTPS tunnel).

| Setting | Default | What it does |
|---|---|---|
| `PORT` | `8080` | Port to listen on |
| `ADMIN_PIN` | `1234` | PIN for `/admin/`. **Change it.** Changing it logs everyone out |
| `DATA_DIR` | `./data` | Where the JSON files live (`state.json`, `menu.json`, `orders.json`) when Supabase is not set up |
| `TRUST_PROXY` | off | Set to `1` behind a host's proxy (Render, Railway, Fly, nginx) so rate limits see real visitor IPs. Turned on by itself on Vercel |
| `SUPABASE_URL` | — | Supabase project URL. With `SUPABASE_SERVICE_ROLE_KEY`, the state, menu and orders (and photos, unless ImageKit is set) are kept in Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | — | Supabase **service role** key (server-side only; never sent to the browser) |
| `SUPABASE_BUCKET` | `menu-photos` | Storage bucket for menu photos (when ImageKit is not set) |
| `SUPABASE_ACCESS_TOKEN` | — | Optional Supabase **personal access token** (`sbp_…`, server-side only). With it, the server runs `supabase/schema.sql` by itself when the tables are missing, so a fresh project needs no manual SQL. The service role key cannot do this: the REST API only reads and writes rows |
| `SUPABASE_PROJECT_REF` | from `SUPABASE_URL` | Optional project ref, only needed when `SUPABASE_URL` is not `https://<project-ref>.supabase.co` |
| `IMAGEKIT_PRIVATE_KEY` | — | ImageKit **private key**. With `IMAGEKIT_URL_ENDPOINT`, menu photos go to ImageKit and are served from its CDN |
| `IMAGEKIT_URL_ENDPOINT` | — | ImageKit URL endpoint, e.g. `https://ik.imagekit.io/your_imagekit_id` |
| `IMAGEKIT_FOLDER` | `/menu` | ImageKit media folder for menu photos |

## Prices and photos from the store page

The store page (`/admin/`) has a **Prices & photos** card. For each item you can:

- change any size's price and press **Save prices** (**Reset** puts all of that item's prices back to the menu's own price);
- **Add photo** / **Change photo**: pick a JPEG, PNG or WebP. The page shrinks it to 1200 px and saves it; the ordering page shows it right away (Kitchen Ticket and Sauce Lab show photos in their tiles, Honey Drip too). **Remove** goes back to the photo on the menu, or the drawn tile art when there is none.

A price change saved here is a small override kept in the state next to the menu's own price (`"itemId:variantId": price`). A price set back to the menu's price drops the override, and saving prices in the food's **Edit** form (below) clears the overrides for that food.

### Orders from the store page

The **Orders** card on the store page lists every order the ordering page sent, newest first:

- **Tabs** for All, New, Done and Cancelled, each with a count. The tab title shows how many new orders are waiting, and the list refreshes by itself every 20 seconds (paused while you are typing in a menu form).
- Each order shows the short code (`#9R24`, the same ref as in the Messenger message), when it came in, delivery or pickup, how the customer pays, their name, number and address (tap to call, text or open the map), the items with sizes, sauces and notes, and the subtotal, delivery fee (with the distance) and total.
- **Mark done**, **Cancel order** or **Reopen** (back to New), **Copy message** (the same text the customer sent on Messenger) and **Delete**.
- The total and the message are worked out by the server from the menu, not taken from the phone: the ordering page sends only item ids, sizes, sauces, quantities and notes (`POST /api/orders`). Sending the same ref twice (a double tap) keeps one copy.

### The menu on the store page

The **Menu & categories** card on the store page edits the whole menu — every category and food, including the ones that came from `config/menu.json`:

- **Add category**: a new section on the ordering page (e.g. Drinks, Sides, Desserts). **Rename** and **Remove category** work on any category; removing one also removes its foods and their photos.
- **Add food** (or **Add food to …** under a category): name, category, optional description and badge, and one or more sizes, each with a price and how many sauces a customer may pick with it (0 = no sauce choice).
- **Edit** and **Remove** work on any food: renaming, moving it to another category, and changing its sizes, prices and sauces. The food's id and its sizes' ids stay the same, so its photo, sold-out switch and cart lines keep working. A photo is added under **Prices & photos** like any other item, and removing the food removes its photo. A category left empty stays (hidden from customers) until you remove the category itself.
- Foods whose sizes and prices are still placeholders show a **prices to check** reminder; ticking **Prices are final** in the food's Edit form clears it.

Changes show on the ordering page in all three designs right away. The menu is kept on its own (the `menu_categories` and `menu_items` tables in Supabase, or `data/menu.json` on a disk host): on the first run it starts from `config/menu.json` and is saved there, and from then on that saved copy is the menu — editing `config/menu.json` afterwards changes nothing until you edit the menu on the store page (or clear the saved menu). Ids are made from the names (`Lemonade` → `lemonade`, a second one → `lemonade-2`) and never change when the name is edited. The menu can have up to 20 categories and 100 foods, 6 sizes per food, and up to 6 sauces.

### Where the changes are saved

Each kind of changing data has its own driver (`lib/storage.js`), picked from the environment, so they mix freely:

**The state** — open/closed, sold out, design, price changes, photo URLs:

| | **JSON file** (default) | **Supabase** |
|---|---|---|
| When | `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are not set | Both set |
| Where | `data/state.json` | one row in the `app_state` table |
| Works on | a server with a disk (laptop, VPS, Railway/Render with a volume) | anywhere, including **Vercel** |

**The menu and the orders** — categories, foods, sizes, prices and flavors; every order sent from the ordering page:

| | **JSON files** (default) | **Supabase** |
|---|---|---|
| When | `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are not set | Both set |
| Where | `data/menu.json` and `data/orders.json` | the `menu_categories`, `menu_items` and `orders` tables |
| Works on | a server with a disk | anywhere, including **Vercel** |

**The photos** — menu item photos added from the store page:

| | **This server's disk** (default) | **ImageKit.io** | **Supabase Storage** |
|---|---|---|---|
| When | nothing else is set | `IMAGEKIT_PRIVATE_KEY` and `IMAGEKIT_URL_ENDPOINT` are set | Supabase is set and ImageKit is not |
| Where | `public/images/uploads/` (served at `/images/uploads/…`) | ImageKit folder `IMAGEKIT_FOLDER` (default `/menu`), served from its CDN | Storage bucket `menu-photos` (or `SUPABASE_BUCKET`) |

For example: ImageKit for photos with Supabase (or with `data/state.json`) for the state. The start-up log, the bottom line of the store page and the "Before going live" checklist all say where changes are going. Under each photo added on the store page, the page also shows its link and where it is served from (e.g. `Served from ImageKit: https://ik.imagekit.io/…`) with a **Copy link** button for sharing it. Removing or replacing a photo deletes only photos this app uploaded: ImageKit needs the photo's `fileId` for that, so it is kept in the state (`photoRefs`); a photo that is only named in `config/menu.json` is never deleted.

On **Vercel the site cannot write to its own files**, so set the Supabase keys there (below). Until you do, the menu and ordering work but nothing can be saved (opening/closing, sold out, prices, photos, menu edits and orders): each answer says why, and a "Before going live" warning on the store page explains it. ImageKit does not change that: photos may go to its CDN, but the state, menu and orders still have to be written somewhere — Supabase on Vercel.

To set Supabase up:

1. Create a project at supabase.com (the free plan is plenty).
2. Create the tables, **one of two ways**:
   - **Let the site do it:** make a personal access token at [supabase.com/dashboard/account/tokens](https://supabase.com/dashboard/account/tokens) (or avatar → **Account → Access Tokens** → **Generate new token** — these are account-level tokens, not under the project's settings) and set `SUPABASE_ACCESS_TOKEN` next to the other keys. On boot the server checks the four tables and, if any are missing, runs `supabase/schema.sql` for you and logs `[storage] Created the Supabase tables and the menu-photos bucket from supabase/schema.sql.` Keep the token server-side only (it can run SQL on your projects) and unset it once the tables exist if you like — the server then only checks that they are there.
   - **By hand:** open **SQL Editor**, paste `supabase/schema.sql`, **Run**. The service role key cannot do this step from code: the REST API reads and writes rows, it cannot run `CREATE TABLE`.
   Either way you get `app_state`, `menu_categories`, `menu_items` and `orders`, the public `menu-photos` bucket, and the access rules (the tables are readable only with the service role key; photos are public to view). Run it again after pulling an update that adds tables: every statement in it is safe to repeat.
3. Copy **Project URL** (Project Settings → Data API) and the **service_role** key (Project Settings → API Keys, under "Legacy API keys") into `.env` (and into Vercel, below). Supabase is retiring `anon`/`service_role` keys in early 2027 in favour of `sb_publishable_…`/`sb_secret_…` keys; a `sb_secret_…` key works in `SUPABASE_SERVICE_ROLE_KEY` too (never the publishable one — it cannot write).
4. Restart. The start-up log prints `[storage] State in Supabase (app_state row); photos in the Supabase Storage bucket "menu-photos".` and `[storage] Menu in Supabase (menu_categories, menu_items); orders in Supabase (orders).` If a table is still missing, the log, the start-up warning and the store page's "Before going live" checklist all say which table it is and how to create it.

To put photos on ImageKit instead:

1. Create an account at imagekit.io and copy the **private key** and **URL endpoint** from **Developer options → API keys**.
2. Put `IMAGEKIT_PRIVATE_KEY` and `IMAGEKIT_URL_ENDPOINT` in `.env` (and in Vercel). `IMAGEKIT_FOLDER` changes the folder (default `/menu`).
3. Restart. The start-up log prints `[storage] …; photos in ImageKit (folder "/menu").`
4. Uploads are done by the server, so the private key is never sent to the browser. If ImageKit refuses an upload, the store page shows its reason (e.g. a wrong key: `ImageKit upload failed (401)…`).

## Before going live: finish the menu

I couldn't read the Facebook page (it needs a login), so the menu is based on the Orani branch's Foodpanda listing plus placeholders. `config/menu.json` holds that starting menu (the menu's first run copies it to Supabase or `data/menu.json`), and everything can then be changed on the store page's **Menu & categories** card:

| Item | Status |
|---|---|
| Coop Box, 40 pcs, choose 4 flavors, ₱2,124 | From Foodpanda |
| Mini Coop Box, ₱1,370 | Price from Foodpanda. **24 pcs / 3 flavors is a guess** |
| Sticky Bites, ₱274 | Foodpanda says "from ₱274". Other sizes unknown |
| Beef Tapa Rice Bowl, ₱274 | From Foodpanda |
| Sticky Wings 6 / 12 / 24 pcs | **Sizes and prices are placeholders** |
| Flavors (Honey Garlic, Soy Garlic, ...) | **Placeholder list** |

Foodpanda prices are often higher than in-store prices. Every item has `"confirmed": false` until someone checks it. The store page shows a "Before going live" checklist until all items are confirmed and the PIN is changed.

Menu format:

```json
{
  "id": "sticky-wings",
  "name": "Sticky Wings",
  "description": "Deep-fried chicken wings and drumettes...",
  "image": "/images/sticky-wings.jpg",
  "badge": "Classic",
  "variants": [
    { "id": "6pc", "name": "6 pcs", "price": 329, "flavors": 1 },
    { "id": "12pc", "name": "12 pcs", "price": 629, "flavors": 2 }
  ],
  "confirmed": true
}
```

- `flavors` is how many flavors the customer may pick for that size (`0` = no flavor choice).
- Each flavor can have `"note"` (a few words on how it tastes, shown when choosing sauces), `"heat"` (0 = not spicy, up to 3 = very spicy) and `"color"` (the sauce color as `#RRGGBB`). The current notes, heat levels and colors are guesses, like the flavor list.
- Put food photos in `public/images/` and set `image` (or add them from the store page's **Prices & photos** card). Items without a photo show a drawn placeholder.
- The server re-reads the file when it changes, so no restart is needed. A typo in the JSON is logged and the last good menu keeps working.
- Never reuse an item `id` for a different product: carts and sold-out switches refer to it.

Store details (address, phone, Facebook/Messenger links, map pin, delivery fee rules, minimum order, payment methods) are in **`config/store.json`**:

- The delivery fee, the store's map pin and the barangay and town list: see **Delivery fee** above.
- `"messengerUrl"` is where orders go (`https://m.me/stickywingsph`). Check it is the shop's own page.
- Customers who choose GCash are told in the message that the store will send its GCash details.
- `"hours"` (e.g. `"daily, 11am to 10pm"`) is shown to customers when the store is closed. Leave it empty to hide it. Opening and closing is still done by hand on the store page.
- The phone number (+63 976 003 2496) and address came from web listings. Double-check them.

The logo and app icons in `public/icons/` are drawn placeholders, not the real Sticky Wings logo. The iPhone launch screens in `public/icons/splash/` and the install screenshots in `public/icons/screens/` show that logo too, so remake them after swapping it in: each launch screen is the logo centered on the design's background color, at the exact pixel size in its file name. Replace `logo.svg`, `icon-192.png`, `icon-512.png`, `maskable-512.png` (artwork inside the middle 80%) and `apple-touch-icon.png` (180×180, no transparency) with the real logo.

## Deploying: Vercel

This project is set up for **Vercel**: `vercel.json` sends every request to `server.js` (as an Express function) and bundles `config/`, `public/`, `data/` and `supabase/schema.sql` (so the server can create the tables on first boot when `SUPABASE_ACCESS_TOKEN` is set). `server.js` only calls `app.listen` when run directly (`npm start`), so the same file works locally and on Vercel. On Vercel the server also turns on `trust proxy` by itself so rate limits see real visitor IPs.

1. Push the project to GitHub (`.env`, `data/` and `public/images/uploads/` are in `.gitignore`) and import it at vercel.com, **or** run `npx vercel` in this folder.
2. In **Project → Settings → Environment Variables** add:
   - `ADMIN_PIN` — your store PIN (not `1234`);
   - `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` — from your Supabase project (see above), **required**: Vercel cannot save to its own files;
   - optional: `SUPABASE_BUCKET` if you renamed the bucket;
   - optional: `IMAGEKIT_PRIVATE_KEY` and `IMAGEKIT_URL_ENDPOINT` (and `IMAGEKIT_FOLDER`) to keep menu photos in ImageKit instead of Supabase Storage.
3. Run `supabase/schema.sql` once in Supabase if you have not already.
4. Deploy. Open `/admin/`, log in, and check the "Before going live" list is clear; the bottom of the store page says where changes are going (e.g. "saved in Supabase; photos are saved in ImageKit").

`data/` is not deployed (it is in `.gitignore` and, on Vercel, unwritable), so the state starts from the defaults in `config/store.json`, and the menu and orders start from `config/menu.json` and nothing, then whatever is in Supabase. The first boot copies `config/menu.json` into the `menu_categories` and `menu_items` tables; from then on, menu edits are made on the store page and saved in Supabase (so editing `config/menu.json` later has no effect until the saved menu is cleared).

Any other Node host with HTTPS and a **persistent disk** still works too: set `ADMIN_PIN`, `TRUST_PROXY=1` and `DATA_DIR` to the mounted volume path, and start with `npm start`. Without Supabase or a disk, changes are wiped on every restart or redeploy.

After you change `public/app.js`, `public/honey.css`, `public/lab/`, `public/ticket/`, `public/admin/` or the icons, bump `VERSION` in `public/sw.js` so installed copies drop their old cache. If a design's look changes a lot, retake its install screenshots in `public/icons/screens/` (780×1688 PNG, a phone screen at 2×).

### Getting customers to it

- Set the Facebook Page's action button (e.g. **Order Food**) to the site link, and pin a post with it.
- Use the link as the Messenger greeting or saved reply ("Order here: ...").
- When someone opens it in the Facebook app, the page itself explains how to open it in Chrome or Safari and add it to the home screen.

## Good to know

- **Orders go to Messenger, and the store keeps a copy.** Every order sent from the ordering page is saved on the server (Supabase, or `data/orders.json` on a disk host) and listed on the store page's **Orders** card, with the total and message worked out by the server from the menu. Each customer's details, cart and past orders are saved only in their own browser.
- **Check every order in Messenger.** The total written in the customer's message is worked out on their phone, so someone could edit it before sending: the total on the store page's **Orders** card is the one the server worked out from the menu — cook and charge by that one.
- **Messenger pre-fills the message on most phones** (the m.me link's `text` setting). When it doesn't, the customer is told to paste it: the order is copied on tap.
- **No accidental double taps:** when a tap changes what is under the finger (a page opens, a pop-up closes), a second tap on the same spot within a moment is ignored, so a quick second tap can't land on the send button. Taps elsewhere and the keyboard always work at once.
- No online card or GCash payment processing. GCash is "send money, then send a screenshot".

## Files

```
server.js                  store PIN, open/closed and sold-out state, menu edits, orders (takes and works out the total), photos, static files
lib/storage.js             where the changing data lives: state in data/state.json or Supabase; menu in data/menu.json or Supabase; orders in data/orders.json or Supabase; photos on disk, in Supabase Storage or ImageKit
lib/env.js                 reads .env (KEY=value) into the environment; no dependency
supabase/schema.sql        Supabase setup: app_state, menu_categories, menu_items and orders tables, menu-photos bucket and access rules
vercel.json                Vercel build: server.js as the function, config/public/data bundled
.env.example               copy to .env and fill in (PIN, optional Supabase and ImageKit keys)
data/state.json            saved state on a disk host (open/closed, sold out, design, price changes, photo URLs and ImageKit file ids) — not committed
data/menu.json             saved menu on a disk host (categories, foods, sizes, prices, flavors) — not committed
data/orders.json           saved orders on a disk host — not committed
public/images/uploads/     photos added from the store page on a disk host — not committed
config/store.json          store details, map pin, delivery fee rules, barangay and town centres, payment methods, live design
config/menu.json           the starting menu, flavors and prices (copied on the first run; then edited on the store page)
public/index.html          customer app shell, Honey Drip design
public/app.js              Honey Drip app (menu, cart, checkout sent on Messenger, past orders, install prompts)
public/honey.css           Honey Drip styles (its spacing, corner and text sizes are defined once at the top)
public/styles.css          store page styles
public/lab/                Sauce Lab design (its own page, app and styles)
public/ticket/             Kitchen Ticket design: index.html, ticket.css (every size, corner and spacing is defined once at the top), and the app in core.js (data, cart, the Messenger order), ui.js (icons, toast, stepper), menu.js (menu and the sauce punch card), checkout.js (cart, Finish in Messenger, details), account.js (past orders, me, install help) and main.js (shell, router, double-tap guard)
public/shared/delivery.js  delivery distance, fee and the Messenger order message (used by every design)
public/designs/            "Pick a design" page and the raters' scorecards (ratings.json)
public/sw.js               service worker: offline menu, installability, notification clicks
public/manifest.webmanifest base manifest; the server fills in the live design's colors and screenshots
public/icons/screens/      install screenshots, one pair per design
public/icons/splash/       iPhone launch screens, one set per design
public/admin/              store page: open/closed, sold out, design (+ its own installable manifest)
public/icons/              logo and app icons (placeholders)
```
