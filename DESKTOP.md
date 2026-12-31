# Motion Studio for Windows
Your episodes and channel folders are NOT part of the code. After installing, run the app once, then Folders > Open studio folder and copy `episodes` and `channel` from my-content.zip into it.

Build without GitHub: install Node 22, then run `npm install`, `cd vendor/kokoro`, `npm install`, `cd ../..`, `npm run dist`. The installer is in `dist/`.

Build with GitHub: put these files in a GitHub repository (include the hidden .github folder), open Actions, run "Build Windows app", download the MotionStudio-windows artifact.

- Needs Chrome or Edge installed (Edge comes with Windows).
- First voice build downloads the Kokoro model, so it needs internet once.
- Older episodes that use Piper voices need your old vendor/piper and vendor/voices folders: Folders > Open studio folder, then copy them into vendor/.
- YouTube: in Google Cloud Console create a project, enable "YouTube Data API v3", set up the OAuth consent screen, create an OAuth client of type "Desktop app", and paste its ID and secret into Import and Schedule. While the consent screen is in "Testing", add yourself as a test user; Google then expires the sign-in after 7 days.
- MCP: Folders > Show MCP config, and copy it into your AI app. Start the studio once first. The AI can draft posts and import zips, but cannot upload.

## Other platforms
- Add `http://127.0.0.1:4870/oauth` as a redirect URI for TikTok.
- TikTok: create an app at developers.tiktok.com (Desktop), add Login Kit and Content Posting API with the video.upload scope, and add your account as a test user while unreviewed. Videos arrive in your TikTok inbox; you add the caption and tap Post.
- Facebook and Instagram: you need a Facebook Page, and an Instagram professional account linked to it. At developers.facebook.com create an app, then in Graph API Explorer make a user token with pages_show_list, pages_read_engagement, pages_manage_posts, instagram_basic and instagram_content_publish. Paste app ID, secret and token. The first Page on the account is used.
