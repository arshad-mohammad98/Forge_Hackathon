"""Evaluate the trained Set E model on 20 handcrafted URLs and 10 campus messages.

Usage (from ``backend/``):
    python -m scripts.evaluate_sanity

SAFETY: Uses only RFC 2606 / RFC 6761 reserved `.example.*` and RFC 5737 `192.0.2.x`
test domains. Never uses real brands or real phishing domains and never visits URLs.
"""

from __future__ import annotations

from app.services.analysis_service import analyze_content, analyze_url, clear_model_cache

HANDWRITTEN_20_URLS: list[tuple[str, str, str]] = [
    # 10 legitimate (short, long, https, http)
    ("Legit 01 (short https)", "legitimate", "https://campus.example.test"),
    ("Legit 02 (short http)", "legitimate", "http://library.example.test"),
    ("Legit 03 (dept https)", "legitimate", "https://cs.university.example.test/faculty"),
    ("Legit 04 (long path https)", "legitimate", "https://catalog.college.example.test/2026/undergraduate/computer-science/syllabus"),
    ("Legit 05 (query params https)", "legitimate", "https://events.campus.example.test/calendar?term=fall&dept=math"),
    ("Legit 06 (http notice)", "legitimate", "http://status.campus.example.test/maintenance"),
    ("Legit 07 (research https)", "legitimate", "https://lab.biology.example.org/publications/annual-report"),
    ("Legit 08 (long http docs)", "legitimate", "http://handbook.college.example.edu/policies/academic-integrity/section-4"),
    ("Legit 09 (alumni https)", "legitimate", "https://alumni.institute.example.test/giving"),
    ("Legit 10 (dining short)", "legitimate", "https://dining.example.test/menu"),
    # 10 phishing-style (including several https:// URLs)
    ("Phish 01 (https sso lure)", "phishing", "https://sso.verify-campus-account.example.test/login/update"),
    ("Phish 02 (https helpdesk)", "phishing", "https://helpdesk.account-check.example.test/password/reset?step=1&auth=now"),
    ("Phish 03 (https webmail)", "phishing", "https://webmail-login-secure.example.test/verify/mailbox/token"),
    ("Phish 04 (https punycode)", "phishing", "https://xn--portal-login-9qa.example.test/secure/account"),
    ("Phish 05 (https risky TLD)", "phishing", "https://free-wallet-claim.example.xyz/login/bank"),
    ("Phish 06 (https high entropy)", "phishing", "https://a9x4k2m8q7z1p3v5.example.test/verify/password/update"),
    ("Phish 07 (http IP + port)", "phishing", "http://192.0.2.55:8080/login/verify-password-bank"),
    ("Phish 08 (https @ lure)", "phishing", "https://campus.example.test@verify-wallet.example.test/secure/login"),
    ("Phish 09 (http shortener)", "phishing", "http://bit.ly/free-tuition-grant"),
    ("Phish 10 (https deep pct)", "phishing", "https://login-update-free.example.gq/a/b/c/d/secure%20account%2Fverify"),
]

SANITY_5_SAFE_MESSAGES: list[tuple[str, str, str]] = [
    ("Safe 1: Class schedule", "Hi everyone, Thursday database systems lecture moves to Room 204 next week.", "https://portal.campus.example.test/courses"),
    ("Safe 2: Library hours", "Library study rooms stay open until 11 PM during finals week. Check the catalog here.", "https://library.campus.example.test/hours"),
    ("Safe 3: Registrar deadline", "Reminder from the registrar: Friday is the last day to drop fall courses without penalty.", "https://registrar.university.example.test/calendar"),
    ("Safe 4: Faculty draft", "Please review the attached seminar syllabus draft before Monday afternoon meeting.", ""),
    ("Safe 5: IT HTTP maintenance", "Scheduled campus network maintenance starts Sunday at 2 AM; view status updates.", "http://status.campus.example.test/notice"),
]

SANITY_5_SUSPICIOUS_MESSAGES: list[tuple[str, str, str]] = [
    ("Suspicious 1: Credential phishing HTTPS", "URGENT: Your campus password expires in 2 hours. Verify your account immediately or lose access.", "https://sso.verify-campus-login.example.test/auth/update"),
    ("Suspicious 2: Helpdesk OTP lure", "IT Helpdesk Notice: confirm your OTP verification code right now to prevent account suspension.", "https://helpdesk-otp-reset.example.xyz/login"),
    ("Suspicious 3: IP host URL + bank alert", "Bank security alert: unusual activity detected. Update your password and PIN now.", "http://192.0.2.55:8080/login/verify-account"),
    ("Suspicious 4: Prize + attachment lure", "You won a free student grant voucher! Open attached invoice.zip and enter your bank details.", "http://bit.ly/grant-claim-test"),
    ("Suspicious 5: Principal lure + mismatch", "Urgent request from the principal: confirm credentials at [campus.example.test](https://192.0.2.88/wallet/login).", "https://192.0.2.88/wallet/login"),
]


def main() -> int:
    clear_model_cache()
    print("=== 20 Hand-Written URL Evaluation ===")
    flagged_https_phish: list[tuple[str, int, str]] = []
    for name, expected, url in HANDWRITTEN_20_URLS:
        res = analyze_url(url)
        ml_pct = round(res.ml_probability * 100, 1) if res.ml_probability is not None else None
        is_https_phish_low = (
            expected == "phishing" and url.startswith("https://") and res.risk_score < 50
        )
        flag = " [FLAG: HTTPS phishing < 50]" if is_https_phish_low else ""
        if is_https_phish_low:
            flagged_https_phish.append((name, res.risk_score, url))
        top = [(s.code, s.weight) for s in res.signals[:3]]
        print(
            f"  {name:<30} expected={expected:<10} score={res.risk_score:>3} "
            f"class={res.classification:<10} ml_p={ml_pct}% top={top}{flag}"
        )

    print(f"\nHTTPS phishing-style URLs scoring < 50: {len(flagged_https_phish)}")
    for item in flagged_https_phish:
        print(f"  - {item[0]}: score={item[1]} url={item[2]}")

    print("\n=== 10 Sanity-Check Messages (5 Safe, 5 Suspicious) ===")
    for group_name, cases in (
        ("SAFE MESSAGES", SANITY_5_SAFE_MESSAGES),
        ("SUSPICIOUS MESSAGES", SANITY_5_SUSPICIOUS_MESSAGES),
    ):
        print(f"\n-- {group_name} --")
        for name, txt, url in cases:
            r = analyze_content(txt, url)
            top = [(s.code, s.weight) for s in r.signals[:3]]
            print(
                f"  {name:<42} score={r.risk_score:>3} class={r.classification:<10} "
                f"ml_p={r.ml_probability} top={top}"
            )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
