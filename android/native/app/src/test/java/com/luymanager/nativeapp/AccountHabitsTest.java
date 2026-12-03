package com.luymanager.nativeapp;

import static org.junit.Assert.*;

import java.util.ArrayList;
import java.util.Arrays;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;

/** Mirrors `src/lib/domain/account-habits.test.ts`. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35)
public class AccountHabitsTest {
  static JSONObject account(String id, String currency, boolean isMain, int sortOrder)
      throws Exception {
    return new JSONObject()
        .put("id", id)
        .put("name", id)
        .put("currency", currency)
        .put("is_active", true)
        .put("is_main", isMain)
        .put("sort_order", sortOrder);
  }

  static JSONObject tx(
      String accountId, String type, long amount, String occurredAt, String transferGroup)
      throws Exception {
    JSONObject row =
        new JSONObject()
            .put("account_id", accountId)
            .put("type", type)
            .put("amount", amount)
            .put("occurred_at", occurredAt);
    if (transferGroup != null) row.put("transfer_group_id", transferGroup);
    return row;
  }

  @Test
  public void mainAccountsLeadEvenWhenAnotherAccountHasMoreUse() throws Exception {
    JSONObject aba = account("aba", "USD", false, 0);
    JSONObject wing = account("wing", "KHR", true, 2);
    JSONObject cash = account("cash", "USD", false, 1);

    JSONArray txs =
        new JSONArray()
            .put(tx("aba", "expense", -500, "2026-11-20T12:00:00+07:00", null))
            .put(tx("aba", "expense", -500, "2026-11-19T12:00:00+07:00", null))
            .put(tx("aba", "expense", -500, "2026-11-18T12:00:00+07:00", null));

    AccountHabits habits = AccountHabits.learn(txs);
    ArrayList<JSONObject> ranked = habits.rank(Arrays.asList(aba, cash, wing), "expense");

    assertEquals("wing", ranked.get(0).getString("id"));
    assertEquals("aba", ranked.get(1).getString("id"));
    assertEquals("cash", ranked.get(2).getString("id"));
  }

  @Test
  public void usualDestinationPrefersHabitualRouteThenOtherCurrency() throws Exception {
    JSONObject usd = account("usd-1", "USD", true, 0);
    JSONObject cashUsd = account("usd-2", "USD", false, 1);
    JSONObject wing = account("khr-1", "KHR", false, 2);

    // Learned route: khr-1 -> usd-2; usd-1 -> khr-1.
    JSONArray txs =
        new JSONArray()
            .put(tx("khr-1", "transfer", -10000, "2026-11-20T12:00:00+07:00", "g3"))
            .put(tx("usd-2", "transfer", 250, "2026-11-20T12:00:00+07:00", "g3"))
            .put(tx("usd-1", "transfer", -1000, "2026-11-19T12:00:00+07:00", "g2"))
            .put(tx("khr-1", "transfer", 4100000, "2026-11-19T12:00:00+07:00", "g2"));

    AccountHabits habits = AccountHabits.learn(txs);
    assertEquals(
        "khr-1", habits.usualDestination(Arrays.asList(usd, cashUsd, wing), "usd-1").getString("id"));
    assertEquals(
        "usd-2", habits.usualDestination(Arrays.asList(usd, cashUsd, wing), "khr-1").getString("id"));

    // With no history at all, prefer the other currency over a same-currency account.
    AccountHabits empty = AccountHabits.learn(new JSONArray());
    assertEquals(
        "khr-1", empty.usualDestination(Arrays.asList(usd, cashUsd, wing), "usd-1").getString("id"));
  }
}
