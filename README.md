# ListHop

A Chrome extension that copies Facebook Marketplace listings into Kijiji's post-ad form.

## Install

1. Unzip the folder somewhere permanent.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the `listhop` folder.
4. Reload any Facebook tabs that were already open.

Be signed in to Facebook and Kijiji, and have a Kijiji location chosen.

## Use

- **One listing:** open it on Marketplace and press **Copy to Kijiji**.
- **Several:** on Marketplace > Selling > Your listings, tick the ones you want, then **Copy to Kijiji**.

Each listing opens briefly in a background tab to be read, then appears in the queue. Check the category and
price, then press **Fill first ad**. Kijiji's form is filled in; you check it and click **Post Your Ad**.
The next listing opens afterwards, in the same tab.

## Good to know

- It never clicks Post, and never selects paid promotions.
- Location, phone and email are whatever Kijiji has saved for you.
- Kijiji limits: 64-character titles and 10 photos.
- The price number is copied exactly as it is on Facebook.
- Only Buy & Sell categories are included (no vehicles, rentals or services).
- Everything stays in your browser. There is no server and no tracking.

If Facebook or Kijiji changes its pages, the places to look are `fb-parse.js` (reading), `cards()` in
`facebook.js` (checkboxes) and the `#ids` in `kijiji.js` (form fields).
