"""Run from apps/server with the matching billing config and a complete Income CSV including Order ID.
bun scripts/polar-orders.ts | python3 scripts/reconcile-polar.py income.csv payout.csv

Read-only. Match the original transaction time and net including fee lines, since
Polar's payout CSV has no Order ID. This does not confirm receipt at the bank.
"""
import csv
import json
import sys
from collections import defaultdict
from datetime import datetime
from decimal import Decimal


def require(condition, message):
    if not condition:
        raise ValueError(message)


def instant(value):
    date = datetime.fromisoformat(value.replace("Z", "+00:00"))
    require(date.utcoffset() is not None, "Missing time zone")
    return date


def amount(value):
    number = Decimal(value)
    require(number.is_finite() and number.as_tuple().exponent >= -2, "Invalid amount")
    return number


def rows(path, fields):
    with open(path, encoding="utf-8-sig", newline="") as source:
        reader = csv.DictReader(source, strict=True)
        headers = reader.fieldnames or []
        require(len(headers) == len(set(headers)) and fields <= set(headers), "Invalid export columns")
        for row in reader:
            require(None not in row and None not in row.values(), "Incomplete CSV row")
            yield row


def reconcile(orders, income, payout):
    groups = defaultdict(list)
    transfers = set()
    for line in payout:
        transfers.add((line["Payout ID"], line["Currency"].lower(), amount(line["Payout Total"])))
        require(line["Transaction ID"], "Missing transaction ID")
        groups[line["Transaction ID"]].append((instant(line["Date"]), amount(line["Amount"])))
    require(len(transfers) == 1, "Expected exactly one payout")
    payout_id, currency, total = transfers.pop()
    require(payout_id and currency and total > 0, "Invalid payout")
    require(sum(n for group in groups.values() for _, n in group) == total, "Payout total mismatch")

    candidates = defaultdict(list)
    for row in income:
        if row["Status"] == "paid_out" and row["Currency"].lower() == currency:
            candidates[instant(row["Created At"]), amount(row["Net"])].append(row)

    matched = []
    dates = set()
    used = set()
    for tx, lines in groups.items():
        net = sum(n for _, n in lines)
        matches = [r for date in {d for d, _ in lines} for r in candidates[date, net]]
        require(len(matches) == 1, "Missing or ambiguous income transaction")
        row = matches[0]
        key = (instant(row["Created At"]), net)
        require(key not in used, "Income transaction reused")
        used.add(key)
        dates.add(instant(row["Paid Out At"]))
        order = orders.get(row["Order ID"])
        require(order and order.get("delivery") in {"granted", "expired", "reversed"},
                "Missing or unresolved order")
        if order["currency"] == currency and row["Gross"] and amount(row["Gross"]) > 0:
            require(amount(row["Gross"]) * 100 == order["total"] and
                    amount(row["Tax"]) * -100 == order["tax"], "Order amount mismatch")
        matched.append({"transaction": tx, "order": order, "net": str(net)})
    require(len(dates) == 1, "Multiple income payout dates")
    require(sum(1 for entries in candidates.values() for r in entries
                if instant(r["Paid Out At"]) in dates) == len(used), "Incomplete payout")
    return {"payout": payout_id, "currency": currency, "total": str(total), "transactions": matched}


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    try:
        orders = {}
        for line in sys.stdin:
            order = json.loads(line)
            require(order["id"] not in orders, "Duplicate order")
            orders[order["id"]] = order
        income = rows(sys.argv[1], {"Created At", "Net", "Currency", "Paid Out At", "Order ID",
                                    "Status", "Gross", "Tax"})
        payout = rows(sys.argv[2], {"Date", "Transaction ID", "Payout ID", "Currency",
                                    "Amount", "Payout Total"})
        print(json.dumps(reconcile(orders, income, payout)))
    except (ArithmeticError, ValueError, OSError, KeyError, csv.Error) as error:
        sys.exit(f"Reconciliation failed: {error}")
