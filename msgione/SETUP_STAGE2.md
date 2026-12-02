# CURRENT SETUP (no SMTP, no SMS yet)
`public/config.js` has `emailMode:"link"` and `skipSms:true`.
- Email: Supabase sends its default confirmation email (a link). Tap Confirm, return to the site, press Continue. No template edit needed.
- Supabase creates an Auth user when signup starts, before email confirmation. If you leave before finishing registration, retrying that email will offer a confirmation resend or sign-in. The remaining registration fields are held in a browser draft until submission; the password is not saved in that draft.
- Mobile: number is saved but not verified (no SMS provider yet).
- Admins: apply `20261202000100_security_assurance.sql` before provisioning/using admin accounts. Admin sign-in requires a TOTP authenticator and the database rejects administrative access until the session reaches AAL2. Test the factor recovery/re-enrollment process before production and maintain a separately provisioned emergency administrator under college policy.
- Codespaces test URL: `https://fluffy-dollop-x5qq456xprj9h6vj5-3000.app.github.dev`
- Authentication > URL Configuration:
  - Add `https://fluffy-dollop-x5qq456xprj9h6vj5-3000.app.github.dev`
  - Add `https://fluffy-dollop-x5qq456xprj9h6vj5-3000.app.github.dev/**`
  - Set the Site URL to the same Codespaces URL while testing.
- Required: Authentication > URL Configuration: Site URL `http://localhost:3000`; Redirect URLs add both `http://localhost:3000` and `http://localhost:3000/**`.
- Built-in Supabase email allows only a few emails per hour. Use a different email each test and do not retry rapidly.
- Later (real launch): set up SMTP, edit the template as below, set `emailMode:"code"`, connect an SMS provider and set `skipSms:false`.

---
# Stage 2 setup: real sign-up, OTP, login

## A. Supabase dashboard settings (one time)
1. **Authentication > Sign In / Providers > Email**: Email enabled, **Confirm email = ON**. Set **Email OTP length = 6**.
2. **Authentication > Email Templates > Confirm signup**: Subject `Your MSGI One verification code`. Replace the body with:
   `<h2>Verify your email</h2><p>Your MSGI One code is <b>{{ .Token }}</b>. It expires soon.</p>`
   (The page asks for this code. The default template only has a link and will not work.)
3. **Authentication > URL Configuration**: Site URL `http://localhost:3000`. Add `http://localhost:3000` under Redirect URLs. Later add your Vercel URL here too.
4. **Authentication > Sign In / Providers > Phone**: enable it and pick an SMS provider (Twilio, MessageBird, Vonage...). Mobile OTP cannot work without one.
5. For testing only: the built-in email sender allows just a few emails per hour. Use your own SMTP (Authentication > Emails > SMTP Settings) for real use.

## B. Run the site locally
```
cd public
python3 -m http.server 3000      # or: npx serve -l 3000
```
Open http://localhost:3000 (do not open index.html by double-clicking).

## C. Test
1. Register: after the academic step you receive an email code. Enter it.
2. Mobile step: press Continue to send the SMS, enter the code, press Continue.
3. Finish. You land on "Verification pending".
4. In Supabase **Table Editor > registrations** you will see your row. Admin approval screens come in Stage 3. For now you can test approval manually in the SQL editor:
   `update public.registrations set status='verified' where registration_number='YOUR_NUMBER';`
   then press **Check status** on the page.
