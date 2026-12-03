package com.luymanager.nativeapp;

import java.io.InputStream;
import java.math.BigDecimal;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import org.json.JSONArray;
import org.json.JSONObject;

class CloudClient {
  static final String CALLBACK = "com.luymanager.nativeapp://auth/callback";
  static final String KEY_REJECTED =
      "The server rejected this app's key. Install the latest app update. Your entries stay on"
          + " this phone.";
  static final String SESSION_EXPIRED =
      "Sign-in expired. Sign in again to sync. Your entries stay on this phone.";
  final SessionVault vault;
  JSONObject session;
  private String verifiedPrecisionOwner;
  private boolean refreshing;
  /**
   * Newest server clock seen during one sync. SQLite stores this as the delta
   * watermark, so the phone does not trust its own clock for `updated_at >`.
   */
  private long syncServerTime;

  /** The server refused our credentials. This is different from the network being unreachable. */
  static final class AuthException extends Exception {
    final boolean signInAgain;

    AuthException(String message, boolean signInAgain) {
      super(message);
      this.signInAgain = signInAgain;
    }
  }

  CloudClient(SessionVault vault) throws Exception {
    this.vault = vault;
    session = vault.load();
  }

  boolean signedIn() {
    return session != null;
  }

  String owner() throws Exception {
    return session.getJSONObject("user").getString("id");
  }

  static final class Response {
    int status;
    String body, range;
    /** Server Date header in milliseconds, or 0 when a test supplied no clock. */
    long serverTime;

    boolean ok() {
      return status >= 200 && status < 300;
    }
  }

  Response request(String method, String path, Object body, boolean auth, int offset)
      throws Exception {
    Response r = transport(method, path, body, auth, offset);
    if (r.status == 401 && auth && !refreshing && session != null && session.has("refresh_token")) {
      // The access token may simply have expired or the clock may be off. Refresh once and retry.
      forceRefresh();
      r = transport(method, path, body, auth, offset);
    }
    if (r.status == 401) throw new AuthException(auth ? SESSION_EXPIRED : KEY_REJECTED, auth);
    return r;
  }

  Response transport(String method, String path, Object body, boolean auth, int offset)
      throws Exception {
    HttpURLConnection c =
        (HttpURLConnection) new URL(BuildConfig.SUPABASE_URL + path).openConnection();
    c.setConnectTimeout(15000);
    c.setReadTimeout(20000);
    c.setInstanceFollowRedirects(false);
    c.setRequestMethod(method);
    c.setRequestProperty("apikey", BuildConfig.SUPABASE_KEY);
    c.setRequestProperty("Content-Type", "application/json");
    if (auth) c.setRequestProperty("Authorization", "Bearer " + session.getString("access_token"));
    if (path.startsWith("/rest/v1/")) {
      // Page through reads with an exact count, but do not ask PostgREST to serialize a
      // written row back: the caller never reads it, and every queued write paid for it.
      if (offset >= 0) c.setRequestProperty("Prefer", "count=exact");
      else if (!method.equals("GET") && !path.startsWith("/rest/v1/rpc/"))
        c.setRequestProperty("Prefer", "return=minimal");
    }
    if (offset >= 0) c.setRequestProperty("Range", offset + "-" + (offset + 999));
    if (body != null) {
      c.setDoOutput(true);
      try (java.io.OutputStream out = c.getOutputStream()) {
        out.write(body.toString().getBytes(StandardCharsets.UTF_8));
      }
    }
    Response result = new Response();
    try {
      try {
        result.status = c.getResponseCode();
      } catch (java.io.IOException e) {
        // Android throws this for any 401 that has no WWW-Authenticate header, which Supabase
        // sends for a bad key or token. It is a rejection, not a network failure.
        String message = String.valueOf(e.getMessage());
        if (!message.contains("authentication challenge")) throw e;
        result.status = 401;
        result.body = "";
        // Nothing was read from the error stream, so this connection cannot be pooled.
        c.disconnect();
        return result;
      }
      result.range = c.getHeaderField("Content-Range");
      result.serverTime = c.getHeaderFieldDate("Date", 0L);
      if (result.serverTime > syncServerTime) syncServerTime = result.serverTime;
      InputStream stream = result.ok() ? c.getInputStream() : c.getErrorStream();
      java.io.ByteArrayOutputStream bytes = new java.io.ByteArrayOutputStream();
      if (stream != null) {
        try (InputStream input = stream) {
          byte[] buffer = new byte[8192];
          int count;
          while ((count = input.read(buffer)) != -1) bytes.write(buffer, 0, count);
        }
      }
      result.body = bytes.toString(StandardCharsets.UTF_8.name());
      return result;
    } catch (Exception e) {
      // Only a failed exchange should close the connection. A fully read response goes back
      // to the pool, so consecutive calls to the same host reuse the TLS connection.
      c.disconnect();
      throw e;
    }
  }

  JSONObject object(Response response) throws Exception {
    if (!response.ok())
      throw new Exception(
          "Server request failed ("
              + response.status
              + "). Your unsynced entries remain on this phone.");
    return new JSONObject(response.body);
  }

  void authenticate(String code, String verifier) throws Exception {
    authenticate(code, verifier, null);
  }

  /** When expectedOwner is set, a different account is refused before anything is stored. */
  void authenticate(String code, String verifier, String expectedOwner) throws Exception {
    JSONObject previous = session;
    JSONObject token =
        object(
            request(
                "POST",
                "/auth/v1/token?grant_type=pkce",
                new JSONObject().put("auth_code", code).put("code_verifier", verifier),
                false,
                -1));
    session = token;
    refreshing = true;
    try {
      JSONObject user = object(request("GET", "/auth/v1/user", null, true, -1));
      token.put("user", user);
      java.util.UUID.fromString(user.getString("id"));
      if (expectedOwner != null && !expectedOwner.equals(user.getString("id")))
        throw new Exception(
            "That Google account is different from the one on this phone. Sign in with the"
                + " original account.");
      vault.save(token);
    } catch (Exception e) {
      session = previous;
      throw e;
    } finally {
      refreshing = false;
    }
  }

  void refresh() throws Exception {
    if (session != null && session.has("user") && session.has("access_token")) {
      long expiresAt = session.optLong("expires_at", 0L);
      if (expiresAt * 1000L > System.currentTimeMillis() + 60_000L) return;
    }
    forceRefresh();
  }

  void forceRefresh() throws Exception {
    JSONObject previous = session;
    refreshing = true;
    try {
      Response response =
          request(
              "POST",
              "/auth/v1/token?grant_type=refresh_token",
              new JSONObject().put("refresh_token", session.getString("refresh_token")),
              false,
              -1);
      if (response.status == 400 || response.status == 403)
        throw new AuthException(SESSION_EXPIRED, true);
      JSONObject next = object(response);
      session = next;
      try {
        JSONObject user = object(request("GET", "/auth/v1/user", null, true, -1));
        if (!user.getString("id").equals(previous.getJSONObject("user").getString("id")))
          throw new Exception("Account changed during refresh");
        next.put("user", user);
        vault.save(next);
      } catch (Exception e) {
        session = previous;
        throw e;
      }
    } finally {
      refreshing = false;
    }
  }

  /** Make sure the access token lasts at least `seconds` more, before handing it to the web view. */
  void ensureFresh(long seconds) throws Exception {
    if (session == null) throw new AuthException(SESSION_EXPIRED, true);
    long left = session.optLong("expires_at", 0L) - System.currentTimeMillis() / 1000L;
    if (!session.has("user") || left < seconds) forceRefresh();
  }

  /**
   * Take back a session the web view refreshed. Only one party may own the refresh token, so the
   * phone adopts the newer session instead of refreshing a token the web app has already used.
   */
  synchronized boolean adoptWebSession(JSONObject web) {
    try {
      if (session == null || web == null) return false;
      String refresh = web.optString("refresh_token", "");
      if (refresh.isEmpty() || web.optString("access_token", "").isEmpty()) return false;
      if (refresh.equals(session.optString("refresh_token"))) return false;
      JSONObject user = web.optJSONObject("user");
      if (user == null || !owner().equals(user.optString("id"))) return false;
      if (web.optLong("expires_at", 0L) < session.optLong("expires_at", 0L)) return false;
      JSONObject merged = new JSONObject(web.toString());
      persist(merged);
      session = merged;
      return true;
    } catch (Exception e) {
      return false;
    }
  }

  /** Stores a session securely. Separate so tests can run without the Android keystore. */
  void persist(JSONObject value) throws Exception {
    vault.save(value);
  }

  /** The USD to KHR rate the web app would use today: the newest day, your own rate first. */
  BigDecimal fetchUsdKhr() throws Exception {
    String today = java.time.LocalDate.now(java.time.ZoneId.of("Asia/Phnom_Penh")).toString();
    Response r =
        request(
            "GET",
            "/rest/v1/exchange_rates?select=rate,as_of,user_id&base_currency=eq.USD"
                + "&quote_currency=eq.KHR&as_of=lte."
                + today
                + "&order=as_of.desc&limit=8",
            null,
            true,
            -1);
    if (!r.ok()) throw new Exception("Could not download the exchange rate.");
    return pickRate(new JSONArray(r.body));
  }

  static BigDecimal pickRate(JSONArray rows) throws Exception {
    if (rows.length() == 0) return null;
    String day = rows.getJSONObject(0).getString("as_of");
    BigDecimal chosen = null;
    for (int i = 0; i < rows.length(); i++) {
      JSONObject row = rows.getJSONObject(i);
      if (!day.equals(row.getString("as_of"))) break;
      BigDecimal value = new BigDecimal(String.valueOf(row.get("rate")));
      if (value.signum() <= 0) continue;
      if (!row.isNull("user_id")) return value;
      if (chosen == null) chosen = value;
    }
    return chosen;
  }

  JSONArray readAll(String table) throws Exception {    String scope = table.equals("profiles") ? "id" : "user_id";
    String path = "/rest/v1/" + table + "?select=*&" + scope + "=eq." + owner() + "&order=id.asc";
    JSONArray all = new JSONArray();
    int offset = 0, total = Integer.MAX_VALUE;
    java.util.HashSet<String> seen = new java.util.HashSet<>();
    while (offset < total) {
      Response r = request("GET", path, null, true, offset);
      if (!r.ok())
        throw new Exception("Could not download " + table + ". Cached data is unchanged.");
      if (r.range == null || !r.range.matches(".*/[0-9]+"))
        throw new Exception("Server did not confirm the complete ledger size");
      int count = Integer.parseInt(r.range.substring(r.range.indexOf('/') + 1));
      if (offset > 0 && count != total)
        throw new Exception("Ledger changed during download. Retry sync.");
      total = count;
      JSONArray page = new JSONArray(r.body);
      if (page.length() == 0 && offset < total) throw new Exception("Incomplete ledger download");
      for (int i = 0; i < page.length(); i++) {
        JSONObject row = page.getJSONObject(i);
        if (!seen.add(row.getString("id")))
          throw new Exception("Ledger changed during download. Retry sync.");
        if (!row.getString(scope).equals(owner()))
          throw new Exception("Server returned a row from another account");
        all.put(row);
      }
      offset += page.length();
      if (offset > total) throw new Exception("Server returned an inconsistent ledger size");
    }
    return all;
  }

  /**
   * Rows changed since the last sync, oldest first.
   *
   * A delta is paged by size rather than by a checked total because rows can be
   * edited while it downloads; a moving total is normal here, not corruption.
   * The next sync re-reads from an earlier watermark, so an overlap is harmless
   * and duplicates are collapsed by id.
   */
  JSONArray readSince(String table, long since) throws Exception {
    String scope = table.equals("profiles") ? "id" : "user_id";
    String path =
        "/rest/v1/"
            + table
            + "?select=*&"
            + scope
            + "=eq."
            + owner()
            + "&updated_at=gt."
            + java.time.Instant.ofEpochMilli(since)
            + "&order=updated_at.asc,id.asc";
    JSONArray all = new JSONArray();
    java.util.LinkedHashMap<String, JSONObject> seen = new java.util.LinkedHashMap<>();
    int offset = 0;
    while (true) {
      Response r = request("GET", path, null, true, offset);
      if (!r.ok())
        throw new Exception("Could not download " + table + ". Cached data is unchanged.");
      JSONArray page = new JSONArray(r.body);
      for (int i = 0; i < page.length(); i++) {
        JSONObject row = page.getJSONObject(i);
        if (!row.getString(scope).equals(owner()))
          throw new Exception("Server returned a row from another account");
        seen.put(row.getString("id"), row);
      }
      offset += page.length();
      int total = -1;
      if (r.range != null && r.range.matches(".*/[0-9]+"))
        total = Integer.parseInt(r.range.substring(r.range.indexOf('/') + 1));
      if (page.length() == 0) break;
      if (total >= 0 ? offset >= total : page.length() < 1000) break;
    }
    for (JSONObject row : seen.values()) all.put(row);
    return all;
  }

  void validatePrecision() throws Exception {
    String currentOwner = owner();
    if (currentOwner.equals(verifiedPrecisionOwner)) return;
    Response r =
        request("POST", "/rest/v1/rpc/ledger_precision_version", new JSONObject(), true, -1);
    if (!r.ok() || !r.body.trim().equals("2"))
      throw new Exception("Database precision could not be verified. Nothing was uploaded.");
    verifiedPrecisionOwner = currentOwner;
  }

  /** Rows already verified during one sync pass, shared by every queued write in it. */
  static final class Validation {
    final HashMap<String, JSONObject> accounts = new HashMap<>();
    final HashMap<String, JSONObject> categories = new HashMap<>();
  }

  void send(JSONObject operation) throws Exception {
    send(operation, new Validation());
  }

  /** Non-fatal notice from the last sync (for example, a rejected star update). */
  volatile String lastSyncNotice;

  static final class RejectedPatchException extends Exception {
    RejectedPatchException(String message) {
      super(message);
    }
  }

  void send(JSONObject operation, Validation cache) throws Exception {
    String table = operation.getString("table");
    if ("patch".equals(operation.optString("action"))) {
      if (!table.equals("accounts"))
        throw new RejectedPatchException("Main account change could not be saved.");
      if (!operation.getString("user_id").equals(owner()))
        throw new Exception("Queued entry belongs to another account");
      String id = java.util.UUID.fromString(operation.getString("id")).toString();
      JSONObject rawFields = operation.getJSONObject("fields");
      if (!rawFields.has("is_main") || !(rawFields.get("is_main") instanceof Boolean))
        throw new RejectedPatchException("Main account change could not be saved.");
      JSONObject fields = new JSONObject().put("is_main", rawFields.getBoolean("is_main"));
      Response r =
          request(
              "PATCH",
              "/rest/v1/" + table + "?id=eq." + id + "&user_id=eq." + owner(),
              fields,
              true,
              -1);
      if (r.status >= 400 && r.status < 500)
        throw new RejectedPatchException("Main account change was not saved (" + r.status + ").");
      if (!r.ok())
        throw new Exception("Update refused (" + r.status + "). Will retry on next sync.");
      return;
    }
    JSONArray rows = operation.getJSONArray("rows");
    if (!table.equals("transactions") && !table.equals("accounts") && !table.equals("budgets"))
      throw new Exception("Unsupported queued write");
    for (int i = 0; i < rows.length(); i++)
      if (!rows.getJSONObject(i).getString("user_id").equals(owner()))
        throw new Exception("Queued entry belongs to another account");
    if (rows.length() == 0) throw new Exception("Queued write is empty");
    if (table.equals("transactions")) {
      HashMap<String, JSONObject> checkedAccounts = cache.accounts;
      HashMap<String, JSONObject> checkedCategories = cache.categories;
      try {
        for (int i = 0; i < rows.length(); i++) {
          JSONObject row = rows.getJSONObject(i);
          String accountId = row.getString("account_id");
          JSONObject account = checkedAccounts.get(accountId);
          if (account == null && !checkedAccounts.containsKey(accountId)) {
            account = ownedRow("accounts", accountId);
            checkedAccounts.put(accountId, account);
          }
          if (account == null
              || !account.isNull("deleted_at")
              || !account.optBoolean("is_active", true))
            throw new Exception(
                "The selected account is closed or unavailable. Your entry is still on this"
                    + " phone.");
          if (!account.getString("currency").equals(row.getString("currency")))
            throw new Exception("The account currency changed. Your entry needs review.");
          if (!row.isNull("category_id")) {
            String categoryId = row.getString("category_id");
            JSONObject category = checkedCategories.get(categoryId);
            if (category == null && !checkedCategories.containsKey(categoryId)) {
              category = ownedRow("categories", categoryId);
              checkedCategories.put(categoryId, category);
            }
            if (category == null || !category.isNull("deleted_at"))
              throw new Exception("The selected category is unavailable. Your entry needs review.");
          }
        }
      } catch (Exception validation) {
        // A previously committed entry remains acknowledged even if its account was closed later.
        if (confirmed(table, rows)) return;
        throw validation;
      }
    }
    Response r = request("POST", "/rest/v1/" + table, rows, true, -1);
    if (r.ok()) return;
    if (r.status != 409)
      throw new Exception("Upload refused (" + r.status + "). Review the queued entry and retry.");
    if (!confirmed(table, rows)) throw new Exception("Upload conflict needs review");
  }

  JSONObject ownedRow(String table, String rowId) throws Exception {
    String id = java.util.UUID.fromString(rowId).toString();
    Response existing =
        request(
            "GET", "/rest/v1/" + table + "?id=eq." + id + "&user_id=eq." + owner(), null, true, -1);
    if (!existing.ok()) throw new Exception("Could not verify the selected " + table);
    JSONArray found = new JSONArray(existing.body);
    if (found.length() == 0) return null;
    if (found.length() != 1) throw new Exception("Server returned an ambiguous record");
    JSONObject row = found.getJSONObject(0);
    if (!row.getString("user_id").equals(owner()))
      throw new Exception("Record belongs to another account");
    return row;
  }

  boolean confirmed(String table, JSONArray rows) throws Exception {
    // A lost response may hide a committed insert. Confirm every field before acknowledging it.
    for (int i = 0; i < rows.length(); i++) {
      JSONObject row = rows.getJSONObject(i);
      JSONObject stored = ownedRow(table, row.getString("id"));
      if (stored == null) return false;
      for (java.util.Iterator<String> keys = row.keys(); keys.hasNext(); ) {
        String k = keys.next();
        Object expected = row.get(k), actual = stored.opt(k);
        if (k.equals("occurred_at")) {
          if (!java.time.OffsetDateTime.parse(expected.toString())
              .toInstant()
              .equals(java.time.OffsetDateTime.parse(String.valueOf(actual)).toInstant()))
            throw new Exception("Upload date conflict");
        } else if (!String.valueOf(expected).equals(String.valueOf(actual)))
          throw new Exception("Upload conflict: " + k);
      }
    }
    return true;
  }

  void sync(LedgerStore store) throws Exception {
    syncServerTime = 0;
    lastSyncNotice = null;
    refresh();
    validatePrecision();
    ArrayList<String> acknowledged = new ArrayList<>();
    Validation validation = new Validation();
    for (JSONObject queued : store.pending()) {
      try {
        send(queued.getJSONObject("operation"), validation);
        acknowledged.add(queued.getString("id"));
      } catch (RejectedPatchException e) {
        // Drop permanently refused account star patches so they never block transaction uploads.
        store.discard(queued.getString("id"));
        lastSyncNotice = e.getMessage();
      } catch (Exception e) {
        if (!(e instanceof java.io.IOException) && !(e instanceof AuthException))
          store.failed(queued.getString("id"), e.getMessage());
        throw e;
      }
    }

    long since = store.lastSyncedAt();
    boolean full = since <= 0;
    JSONObject data = new JSONObject();
    for (String table :
        new String[] {"accounts", "categories", "transactions", "budgets", "profiles"})
      data.put(table, full ? readAll(table) : readSince(table, since));
    // `entry_shortcuts` hard-deletes without a `deleted_at` column, so always re-read the small
    // table in full and replace it atomically when the download succeeds.
    JSONArray shortcuts = readAll("entry_shortcuts");

    if (full) {
      data.put("entry_shortcuts", shortcuts);
      store.commitSnapshot(data, acknowledged);
    } else {
      store.mergeSnapshot(data, acknowledged, new JSONObject().put("entry_shortcuts", shortcuts));
    }

    // One minute of overlap keeps a transaction that committed with an earlier
    // now() than the response Date from falling between two syncs.
    long watermark =
        (syncServerTime > 0 ? syncServerTime : System.currentTimeMillis()) - 60_000L;
    store.setLastSyncedAt(Math.max(0L, watermark));
  }
}
