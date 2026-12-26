# ListHop

A Chrome extension that copies listings between Facebook Marketplace and Kijiji, in either direction.

## Install

1. Unzip the folder somewhere permanent.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the `listhop` folder.
4. Reload any Facebook and Kijiji tabs that were already open.

Be signed in to both sites, with a location set on each. Facebook needs to be in English.

## Use

- **One listing:** open it on either site and press **Copy to Kijiji** or **Copy to Facebook**.
- **Several:** tick them on Marketplace > Selling > Your listings, or on Kijiji's My Ads page, then press **Copy**.

Each listing opens briefly in a background tab to be read, then appears in the queue. Check the category, condition
and price, then press **Fill first ad**. The other site's form is filled in; you check it and click the final button
(**Post Your Ad** on Kijiji, **Next** then **Publish** on Facebook). The next listing opens afterwards, in the same tab.

## Good to know

- It never clicks the final button, and never selects paid promotions.
- Location and contact details are whatever each site has saved for you.
- The price number is copied exactly as it is.
- Kijiji limits titles to 64 characters. Both sites take 10 photos.
- Facebook requires a condition. If the Kijiji ad has none, the queue asks for one.
- The queue points out listings you have already copied, so you don't post the same thing twice.
- Buy & Sell items only (no vehicles, rentals or services).
- Everything stays in your browser. There is no server and no tracking.

## If a site changes its pages

| What broke | Where to look |
| --- | --- |
| Reading Facebook listings | `fb-parse.js` |
| Tick boxes on Facebook | `cards()` in `facebook.js` |
| Filling Facebook's form | `fb-fill.js` |
| Reading Kijiji ads, My Ads tick boxes | `kijiji-copy.js` |
| Filling Kijiji's form | the `#ids` in `kijiji.js` |
