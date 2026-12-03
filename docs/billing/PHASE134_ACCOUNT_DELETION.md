# Phase 134: account deletion

People can delete their own account on the new page **`/account`** (link on the Dashboard).
There is no database change and no new Vercel setting.

> **LAWYER REVIEW STILL NEEDED.** The Terms, Privacy and Refund pages are drafts written with an AI.
> The new Privacy text about deletion, Polar and WhatsApp has not been checked by a lawyer either.

## 1. How it works

1. The person types their exact email address and presses "Delete my account".
2. `POST /api/account/delete` checks the login with Supabase, then the rules in part 2.
3. It deletes the profile, then the login through the Supabase admin API. The database then deletes the rest by itself.
4. The browser signs out, clears everything the site saved in it, and shows a goodbye message on Home.

`/billing` was not used for this because that page is hidden while the billing flag is off.
`frontend/api` now has 9 Vercel functions (the Hobby limit is 12).

## 2. What blocks it

| Code | When | What the person must do |
|---|---|---|
| `active_subscription` (409) | A subscription is `trialing`, `active`, `past_due` or `paused`, from **any** provider, `manual` included | Cancel and wait for the paid period to end. Manual plans: you end them by hand. |
| `sole_owner` (409) | They are the **only owner** of an organization, even one with no other members | Add another owner, or delete the organization |
| `two_step_required` (403) | They use an authenticator app and this login has no code | Sign in again with the code |
| `email_mismatch` (400) | The typed email is not exactly theirs | Type it again |

An organization with no other members also blocks, because otherwise its deals would stay in the database with nobody
able to open or delete them. Admins and people in `billing_test_users` go through exactly the same checks.

## 3. What happens to the data

| Data | After deletion |
|---|---|
| `profiles` | Deleted by the endpoint, just before the login |
| Login, API keys, memberships, subscriptions, `saved_calculations`, `billing_test_users` row | Deleted by the database |
| Personal Vault deals | Deleted by the database trigger `vault_delete_personal_deals`, just before the login |
| Share links of those deals | Deleted with their deal |
| `invitations` sent to this email | Kept, but the email is replaced by a random one |
| Organization deals, their share links, organizations, invitations they sent | Kept. The link to the person is emptied. |
| `billing_events` | Kept. `user_id` is emptied. The Polar subscription number stays. |
| `licenses`, `noorfinance_licenses` (old purchases) | **Kept with the buyer's email**, and in `licenses` the old account id |
| `private.licence_move_log` (Phase 124, at most a few rows) | **Kept with the old user id.** The server may not change it. |
| Invitations sent to an **older** email of the same person | **Kept with that old email** |
| Polar, WhatsApp, email inbox, Supabase logs and backups, Vercel logs | Outside our database. Delete by hand if someone asks. |

Nothing has an automatic end date. Decide with the lawyer how long old purchases and billing events should be kept.

## 4. Checked on the live database (3 December 2026)

All 21 links to `auth.users` end in `ON DELETE CASCADE` or `ON DELETE SET NULL`, so none blocks deletion.
**`profiles` and `licenses` are not in that list.** Both tables already existed when their migrations ran, so the link was
never added. That is why the endpoint deletes the profile itself.

Accounts deleted by hand in Supabase before this phase may have left their profile, with its email, behind. If someone
signs up again with such an email, they get no profile. This read-only query counts those rows:

```sql
select count(*) from public.profiles p
where not exists (select 1 from auth.users u where u.id = p.id);
```

## 5. Test on the Preview

**The Preview and the live site share one database, so a deletion on the Preview is real.** Use only a throwaway account.

1. On the Preview, sign up with a new address (for example a `+delete1` version of your own) and confirm it.
2. Save one deal to the Vault and make a share link.
3. Dashboard > "Account deletion". The button must stay grey until the email is exactly right.
4. Optional: create an organization and try to delete. It must refuse. Then delete the organization.
5. Press "Delete my account". You should see Home with the goodbye message, signed out.
6. Sign in with the same address: it must fail. The share link must no longer open.
7. Supabase > Authentication > Users: the throwaway address is gone, everyone else is still there.
8. Supabase > Table Editor > `profiles`: no row has the throwaway address.

To test the plan block, use an account that already has a sandbox or manual plan. It must refuse. **Do not use your own account
for this:** if the block failed, the account would be gone.

## 6. Logs

Vercel > Logs. One line per refusal, for example `Account delete: 409 reason=sole_owner upstream_status=none`.

| Line contains | Meaning |
|---|---|
| `502 reason=profile_error` or `profile_unreachable` | The profile could not be deleted, so the login was not touched. The person can try again. |
| `502 reason=supabase_error` | Supabase refused. Status 500 usually means a table blocks it. 401 or 403: check the service key. |
| `reason=unexpected_error` or `supabase_unreachable` | Check in Supabase whether the account is gone |
| `cleanup reason=invitations_left` | The email is still in old invitations. Remove it by hand. |

## 7. Known gaps

- If Supabase refuses at the last step, the account stays but its profile is already gone. The account still works, and the person can try again.
- Someone with a Polar payment page open in another tab could still pay after deleting. The webhook log then says
  `ignored_unknown_user`: refund them.
- A subscription Polar calls `unpaid` is stored as `canceled` (Phase 129), so it does not block deletion. End it in Polar if you see one.

## 8. Undo

Revert the Phase 134 commit and deploy. Deleted accounts cannot be brought back.
