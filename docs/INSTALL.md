# Installing OLS Analyzer v0.1.0-AFPD Unit

There are two versions of the app. Both run the same program.

## 1. Windows desktop app (PC)

File: `OLS-Analyzer-0.1.0-AFPD-portable.exe` (about 110 MB)

1. Copy the file anywhere, for example to the Desktop or `C:\NewSoftware`.
2. Double-click it. Nothing needs installing, and it doesn't need administrator rights.
3. The first time, Windows may show **"Windows protected your PC"** because the file isn't code-signed.
   Click **More info → Run anyway**.
4. You need an internet connection for the background maps and the terrain model.
   The surfaces, calculations and obstacle analysis all run on the PC.

Notes
* Use the **Obstacles** tab to analyse large obstacle files. Missing ground elevations come from the terrain model.
* A desktop PC has no GPS. In the **Field GPS** tab, click the map and then **Use map point**.
* Your edits in the **Data** tab are saved on that PC.

## 2. Phone version (any phone browser, no GitHub needed)

GPS on a phone only works from a secure (https) web address, so the web version has to be put on a web host once.
File: `ols-analyzer-web.zip` (about 0.8 MB)

### Option A – Netlify Drop (free, about 2 minutes)
1. On the PC, unzip `ols-analyzer-web.zip` into a folder, for example `ols-web`.
2. Go to **https://app.netlify.com/drop** and sign up for a free account with an e-mail address. GitHub isn't needed.
3. Drag the **`ols-web` folder** onto the page.
4. Netlify gives you an address such as `https://something.netlify.app`. You can rename it under *Site configuration → Change site name*,
   for example to `ols-afpd.netlify.app`.
5. Open that address on the phone in Chrome (Android) or Safari (iPhone).
6. Tap **Field GPS → Start GPS** and allow location access.
7. Add it to the home screen. In Chrome use menu ⋮ → *Add to Home screen*. In Safari use Share → *Add to Home Screen*.
   It then opens like an app and keeps working with a weak signal after the first visit.

To update the app later, drag the new folder onto the site's **Deploys** page in Netlify.

### Option B – Cloudflare Pages (free)
Go to dash.cloudflare.com → *Workers & Pages* → *Create* → *Pages* → **Upload assets**. Upload the unzipped folder, and you get a `*.pages.dev` address.

### Option C – your organisation's own web server
Copy the unzipped files to any folder on an **https** web server. No server-side software is needed.

## Phone tips
* **Ground elevation from:** the default is *Phone GPS altitude*. Phone altitude is often accurate only to ±5–20 m, and the tolerance includes this.
  If a reading looks wrong, switch to *Terrain model* or *Enter manually*.
* **GPS altitude reference:** *Auto* chooses ellipsoid height on Android and mean sea level on iPhone. On Android, the AIP geoid undulation (about −98 m) is applied.
* Set **Phone height above ground** to how high you hold the phone (default 1.2 m).

Developed by AFPD Unit-BIA 2026. This is a decision-support tool. Official assessments need surveyed data and approval by the appropriate authority.
