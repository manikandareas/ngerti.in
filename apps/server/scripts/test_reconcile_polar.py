import runpy
import unittest
from pathlib import Path

reconcile = runpy.run_path(str(Path(__file__).with_name("reconcile-polar.py")))["reconcile"]


class PayoutTest(unittest.TestCase):
    def setUp(self):
        self.orders = {"order": {"delivery": "granted", "currency": "idr", "total": 14900000,
                                 "tax": 1476577, "platformFee": 90, "feeCurrency": "usd"}}
        self.row = {"Created At": "2026-12-01T08:00:00+08:00", "Status": "paid_out",
                    "Order ID": "order", "Paid Out At": "2026-12-12T00:00:00Z",
                    "Currency": "usd", "Net": "7.10", "Gross": "149000", "Tax": "-14765.77"}
        self.lines = [{"Date": "2026-12-01T00:00:00Z", "Transaction ID": "tx", "Payout ID": "p",
                       "Currency": "usd", "Amount": n, "Payout Total": "7.10"} for n in ("8", "-0.90")]

    def test_groups_fees_without_subtracting_usd_from_idr(self):
        report = reconcile(self.orders, [self.row], self.lines)
        self.assertEqual(report["total"], "7.10")
        self.assertEqual(report["transactions"][0]["order"]["total"], 14900000)

    def test_refuses_ambiguous_incomplete_and_unresolved_matches(self):
        for income in ([], [self.row, self.row], [dict(self.row, Net="7.11")],
                       [dict(self.row, Status="pending")], [dict(self.row, Currency="idr")]):
            with self.assertRaises(ValueError):
                reconcile(self.orders, income, self.lines)
        with self.assertRaises(ValueError):
            reconcile(self.orders, [self.row], self.lines[:1])
        self.orders["order"]["delivery"] = "review"
        with self.assertRaises(ValueError):
            reconcile(self.orders, [self.row], self.lines)


if __name__ == "__main__":
    unittest.main()
