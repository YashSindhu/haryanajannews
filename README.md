# Haryana Jan News — free-hosted news portal

- **Live Website:** https://haryanajannews.vercel.app/
- **Admin Newsroom Shortcut:** https://haryanajannews.vercel.app/?admin=1
- **GitHub Repository:** https://github.com/YashSindhu/haryanajannews

A responsive Hindi + English news portal with a secure editor login, article publishing, drafts, categories, breaking-news ticker, search, dark mode, reader accounts (bookmarks, likes, comments), news tip inbox, and WebP image uploads.

## Stack and cost

- Frontend: static HTML/CSS/JavaScript
- Backend: Supabase free tier (database, authentication, image storage)
- Hosting: Vercel free tier
- Domain: use the free `*.vercel.app` address; no paid domain required

A live public website cannot be deployed from this project without access to your hosting and Supabase accounts. You own those accounts and credentials; do not send passwords or secret keys in chat.

## 1. Create the backend (Supabase)

1. Create a free project at https://supabase.com/.
2. In the project, open **SQL Editor → New query**.
3. Paste and run all of `supabase/schema.sql`.
4. Open **Project Settings → API**. Copy the **Project URL** and **anon/public key**.
5. Open `config.js` and replace `YOUR_SUPABASE_PROJECT_URL` and `YOUR_SUPABASE_ANON_KEY`.
   - The anon/public key is intended for browser use. Never paste a `service_role` key into `config.js` or any frontend file.
6. In **Authentication → Providers / Sign In**, keep Email enabled. In **Authentication → Settings**, disable public sign-ups.
7. In **Authentication → Users**, create your own user with your email and a strong password. Verify/confirm the user if prompted.
8. Copy that user's UUID. In **SQL Editor**, run this command with your UUID:
   ```sql
   insert into public.admin_users (user_id)
   values ('YOUR-AUTH-USER-UUID');
   ```
   Keep the UUID private. You can add another trusted editor by repeating the insert for their auth user UUID.

## 2. Test locally

You need to serve the folder over HTTP (not open `index.html` as a file). For example, with Python installed:

```bash
cd haryanajannews
python -m http.server 8000
```

Open `http://localhost:8000`. Log in with your admin email/password. Publish a test article and check it appears on the public homepage. Test draft, edit, unpublish, delete, and image upload.

## 3. Publish free on Vercel

1. Create a free account at https://vercel.com/.
2. Create a GitHub repository and upload the contents of this folder (keep `supabase/schema.sql`).
3. In Vercel choose **Add New → Project**, import that GitHub repository.
4. Framework preset: **Other**. Build command: leave blank. Output directory: `.` (or leave default if accepted). Deploy.
5. Vercel will provide a free URL like `your-project-name.vercel.app`. You can rename the Vercel project to `haryanajannews` if that subdomain is available.
6. In Supabase → Authentication → URL Configuration, set **Site URL** to your Vercel URL and add it to **Redirect URLs**.

You can later connect a custom domain if you choose, but it is not needed.

## Admin use

- Open your website → **Admin Login**.
- Sign in with your authorised account.
- **Write a story**: fill Hindi headline, summary and article (required); English fields are optional. Choose category, optionally upload an image, mark breaking, and publish or save as draft.
- **Manage stories**: edit, publish/unpublish, or delete.

## Security notes

- Row Level Security is enabled on the news and admin tables.
- Visitors can read published stories only.
- Only UUIDs explicitly listed in `admin_users` can create, edit, publish, or delete stories and upload images.
- Public account registration is not included in the site.
- Never expose a Supabase `service_role` key. Use only the anon/public key in `config.js`.
- Use a unique strong password and enable MFA in Supabase if available.
- This is a starter portal. Before operating as a professional newsroom, add backups, editorial review, privacy/contact pages, and legal compliance checks.

## Important

The demo preview shown before backend setup is not connected to a database. Real publishing, login and image upload work only after completing the Supabase steps above.
