package com.luymanager.nativeapp;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Mirrors `src/lib/domain/account-habits.ts`: learns which accounts a person uses per role
 * (`expense`, `income`, `from`, `to`) and usual transfer destinations from recent history,
 * then ranks accounts with starred `is_main` accounts leading.
 */
final class AccountHabits {
  static final double RECENCY_DECAY = 0.97;
  static final int HABIT_WINDOW = 200;

  final Map<String, Map<String, Double>> scores = new HashMap<>();
  final Map<String, String> partners = new HashMap<>();
  final Map<String, String> lastActivity = new HashMap<>();
  final Map<String, Integer> txCounts = new HashMap<>();

  AccountHabits() {
    scores.put("expense", new HashMap<>());
    scores.put("income", new HashMap<>());
    scores.put("from", new HashMap<>());
    scores.put("to", new HashMap<>());
  }

  /** Transactions must arrive newest first, matching `MainActivity.transactions`. */
  static AccountHabits learn(JSONArray transactions) {
    AccountHabits habits = new AccountHabits();
    if (transactions == null) return habits;

    HashMap<String, double[]> legWeight = new HashMap<>();
    HashMap<String, String[]> legAccounts = new HashMap<>();

    int total = transactions.length();
    int scoredIndex = 0;
    for (int i = 0; i < total; i++) {
      JSONObject row = transactions.optJSONObject(i);
      if (row == null) continue;
      String accountId = row.optString("account_id", "");
      if (accountId.isEmpty()) continue;

      String occurredAt = row.optString("occurred_at", "");
      String prevAt = habits.lastActivity.get(accountId);
      if (prevAt == null || occurredAt.compareTo(prevAt) > 0) {
        habits.lastActivity.put(accountId, occurredAt);
      }
      habits.txCounts.put(accountId, habits.txCounts.getOrDefault(accountId, 0) + 1);

      if (scoredIndex >= HABIT_WINDOW) continue;
      double weight = Math.pow(RECENCY_DECAY, scoredIndex);
      scoredIndex++;
      String type = row.optString("type", "");
      long amount = row.optLong("amount", 0L);

      String role = roleOf(type, amount);
      if (role != null) {
        Map<String, Double> roleScores = habits.scores.get(role);
        roleScores.put(accountId, roleScores.getOrDefault(accountId, 0.0) + weight);
      }

      if ("transfer".equals(type) && !row.isNull("transfer_group_id")) {
        String group = row.optString("transfer_group_id", "");
        if (!group.isEmpty()) {
          String[] pair = legAccounts.computeIfAbsent(group, ignored -> new String[2]);
          legWeight.putIfAbsent(group, new double[] {weight});
          if (amount < 0) pair[0] = accountId;
          else pair[1] = accountId;
        }
      }
    }

    HashMap<String, HashMap<String, Double>> routes = new HashMap<>();
    for (Map.Entry<String, String[]> entry : legAccounts.entrySet()) {
      String from = entry.getValue()[0];
      String to = entry.getValue()[1];
      if (from == null || to == null || from.equals(to)) continue;
      double w = legWeight.get(entry.getKey())[0];
      HashMap<String, Double> dests = routes.computeIfAbsent(from, ignored -> new HashMap<>());
      dests.put(to, dests.getOrDefault(to, 0.0) + w);
    }

    for (Map.Entry<String, HashMap<String, Double>> entry : routes.entrySet()) {
      String bestDest = null;
      double bestScore = -1.0;
      for (Map.Entry<String, Double> dest : entry.getValue().entrySet()) {
        if (dest.getValue() > bestScore) {
          bestScore = dest.getValue();
          bestDest = dest.getKey();
        }
      }
      if (bestDest != null) habits.partners.put(entry.getKey(), bestDest);
    }
    return habits;
  }

  private static String roleOf(String type, long amount) {
    if ("transfer".equals(type)) return amount < 0 ? "from" : "to";
    if ("expense".equals(type)) return "expense";
    if ("income".equals(type) || "refund".equals(type)) return "income";
    return null;
  }

  ArrayList<JSONObject> rank(List<JSONObject> accounts, String role) {
    return rank(accounts, role, !"to".equals(role));
  }

  ArrayList<JSONObject> rank(List<JSONObject> accounts, String role, boolean prioritizeMain) {
    Map<String, Double> roleScores = scores.getOrDefault(role, new HashMap<>());
    ArrayList<JSONObject> sorted = new ArrayList<>(accounts);
    sorted.sort(
        (a, b) -> {
          if (prioritizeMain) {
            boolean mainA = a.optBoolean("is_main", false);
            boolean mainB = b.optBoolean("is_main", false);
            if (mainA != mainB) return mainB ? 1 : -1;
          }

          String idA = a.optString("id", "");
          String idB = b.optString("id", "");
          int scoreCmp =
              Double.compare(
                  roleScores.getOrDefault(idB, 0.0), roleScores.getOrDefault(idA, 0.0));
          if (scoreCmp != 0) return scoreCmp;

          String atA = lastActivity.getOrDefault(idA, "");
          String atB = lastActivity.getOrDefault(idB, "");
          int atCmp = atB.compareTo(atA);
          if (atCmp != 0) return atCmp;

          int countCmp =
              Integer.compare(txCounts.getOrDefault(idB, 0), txCounts.getOrDefault(idA, 0));
          if (countCmp != 0) return countCmp;

          return Integer.compare(a.optInt("sort_order", 0), b.optInt("sort_order", 0));
        });
    return sorted;
  }

  JSONObject usualDestination(List<JSONObject> accounts, String fromId) {
    ArrayList<JSONObject> others = new ArrayList<>();
    JSONObject from = null;
    for (JSONObject a : accounts) {
      if (fromId != null && fromId.equals(a.optString("id", ""))) from = a;
      else others.add(a);
    }
    if (others.isEmpty()) return null;

    String partner = fromId == null ? null : partners.get(fromId);
    if (partner != null) {
      for (JSONObject a : others) {
        if (partner.equals(a.optString("id", ""))) return a;
      }
    }

    ArrayList<JSONObject> ranked = rank(others, "to");
    Map<String, Double> toScores = scores.get("to");
    for (JSONObject a : ranked) {
      if (toScores.getOrDefault(a.optString("id", ""), 0.0) > 0.0) return a;
    }
    String fromCcy = from == null ? "" : from.optString("currency", "");
    for (JSONObject a : ranked) {
      if (!fromCcy.isEmpty() && !fromCcy.equals(a.optString("currency", ""))) return a;
    }
    return ranked.get(0);
  }
}
