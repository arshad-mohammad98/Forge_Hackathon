"""Static versioned curriculum and 48-question bank for Module M9 Cybersecurity Awareness Centre.

SAFETY & ETHICAL INVARIANTS:
- All example URLs use `.example.test` and personas use `.example.test` strictly.
- Zero live phishing endpoints, real bank links, or real credential inputs exist.
- Question answer keys (`correct_option_id`) and explanations stay exclusively on the server
  and are never serialized into unsubmitted quiz payloads.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal


@dataclass(frozen=True)
class QuizOptionSpec:
    id: str
    label: str


@dataclass(frozen=True)
class QuizQuestionSpec:
    id: str
    question_type: Literal["multiple_choice", "scenario", "true_false"]
    topic_tag: str
    prompt: str
    options: tuple[QuizOptionSpec, ...]
    correct_option_id: str
    explanation: str


@dataclass(frozen=True)
class AwarenessModuleSpec:
    slug: str
    order: int
    title: str
    subtitle: str
    illustration_key: str
    topic_category: str
    estimated_minutes: int
    learning_objectives: tuple[str, ...]
    explanation_sections: tuple[dict[str, str], ...]
    campus_example: dict[str, object]
    key_takeaways: tuple[str, ...]
    questions: tuple[QuizQuestionSpec, ...]


TOPIC_LABELS: dict[str, str] = {
    "phishing_scams": "Phishing & spoofed messages",
    "account_security": "Passwords & multi-factor sign-in",
    "payments_qr": "QR codes, fees & UPI safety",
    "social_device": "Social engineering, Wi-Fi & reporting",
}

PASS_SCORE_RATIO = 0.65  # 4 out of 6 correct passes a module cleanly


AWARENESS_MODULES: tuple[AwarenessModuleSpec, ...] = (
    # -----------------------------------------------------------------------
    # 1. Recognizing phishing messages
    # -----------------------------------------------------------------------
    AwarenessModuleSpec(
        slug="phishing",
        order=1,
        title="Recognizing phishing messages",
        subtitle="Spot urgency pressure, lookalike campus domains, and credential traps before clicking.",
        illustration_key="phishing",
        topic_category="phishing_scams",
        estimated_minutes=4,
        learning_objectives=(
            "Identify mismatches between display names and actual sender domains.",
            "Recognize false urgency involving scholarships, exam holds, or mailbox limits.",
            "Verify links safely before entering any campus credentials.",
        ),
        explanation_sections=(
            {
                "heading": "Why lookalike domains trick busy students",
                "body": (
                    "Phishing messages often pair an official-sounding title—such as Scholarship Desk or Exam Cell—"
                    "with an unregistered domain like portal-verify.example.test instead of your university's "
                    "official domain. Always inspect the full domain name right before the first slash."
                ),
            },
            {
                "heading": "Artificial deadlines disable verification habits",
                "body": (
                    "Threatening account closure within 2 hours or offering limited-seat stipends is designed to "
                    "push quick clicks. Legitimate administrative notices never demand immediate password entry "
                    "over a chat or email link."
                ),
            },
        ),
        campus_example={
            "scenario_title": "Urgent scholarship confirmation email",
            "sender_or_context": "merit-helpdesk@scholarship-update.example.test",
            "excerpt": (
                "FINAL NOTICE: Your ₹18,000 semester stipend expires at 6:00 PM today. Confirm your "
                "student email password at https://sso-claim.example.test/login immediately."
            ),
            "red_flags": [
                "Sender domain is scholarship-update.example.test rather than official campus domain.",
                "Artificial same-day deadline threatening loss of funds.",
                "Direct link asking for your portal password.",
            ],
            "safe_response": "Do not click or reply. Open your university portal independently from your bookmarks and scan or report the message in CampusGuard.",
        },
        key_takeaways=(
            "Check the exact domain name after @ or before the first slash in a URL.",
            "Never enter your campus password via a link inside an urgent email or SMS.",
            "When unsure, scan the message in CampusGuard or verify through the campus office.",
        ),
        questions=(
            QuizQuestionSpec(
                id="phish_q1",
                question_type="multiple_choice",
                topic_tag="URL structure & domains",
                prompt="In https://campus-login.security-check.example.test/portal/auth, what accurately describes each part of the address?",
                options=(
                    QuizOptionSpec("a", "'campus-login' proves the website belongs to your university, regardless of what follows"),
                    QuizOptionSpec("b", "'campus-login' is a subdomain, 'security-check.example.test' is the controlling host domain before the first '/', '/portal/auth' is a server path, and real institutional ownership must match your university's official published domain"),
                    QuizOptionSpec("c", "'/portal/auth' at the end determines which organization operates the website"),
                    QuizOptionSpec("d", "The 'https://' prefix guarantees that the website is operated by campus administrators"),
                ),
                correct_option_id="b",
                explanation="Everything between 'https://' and the first single '/' is the host (subdomains on the left, controlling domain on the right), '/portal/auth' is only a path set by that host, and neither a familiar subdomain label nor HTTPS proves university ownership unless the controlling domain matches your institution's official address.",
            ),
            QuizQuestionSpec(
                id="phish_q2",
                question_type="true_false",
                topic_tag="HTTPS misconception",
                prompt="True or false: A padlock icon (HTTPS) proves that a login link sent via email belongs to your university.",
                options=(
                    QuizOptionSpec("true", "True — HTTPS websites are always trustworthy"),
                    QuizOptionSpec("false", "False — HTTPS only encrypts traffic and can exist on scam sites"),
                ),
                correct_option_id="false",
                explanation="HTTPS only encrypts traffic in transit; fraudulent sites routinely enable free TLS certificates too.",
            ),
            QuizQuestionSpec(
                id="phish_q3",
                question_type="scenario",
                topic_tag="Urgency verification",
                prompt="You receive an SMS saying your library account will be locked in 30 minutes unless you update your password via a short link. What is the safest first step?",
                options=(
                    QuizOptionSpec("a", "Tap the link to check if your name appears on the page"),
                    QuizOptionSpec("b", "Reply STOP so they know your number is active"),
                    QuizOptionSpec("c", "Open the official library website directly using a saved bookmark or campus portal"),
                    QuizOptionSpec("d", "Ask a friend to open the link first on their phone"),
                ),
                correct_option_id="c",
                explanation="Navigating independently via official bookmarks avoids credential-harvesting pages without alerting senders or exposing others.",
            ),
            QuizQuestionSpec(
                id="phish_q4",
                question_type="multiple_choice",
                topic_tag="Sender display names",
                prompt="An email displays 'Academic Dean' as the sender name, while the address is dean-desk19@freehost.example.test. What should you rely on?",
                options=(
                    QuizOptionSpec("a", "The actual email domain after the @ symbol"),
                    QuizOptionSpec("b", "The bold display name shown at the top"),
                    QuizOptionSpec("c", "The university logo image inside the footer"),
                    QuizOptionSpec("d", "Whether other students were CC'd"),
                ),
                correct_option_id="a",
                explanation="Anyone can customize a display name or paste public campus logos; check the actual sender domain after '@' and verify unusual requests through your official campus directory.",
            ),
            QuizQuestionSpec(
                id="phish_q5",
                question_type="true_false",
                topic_tag="Link hover preview",
                prompt="True or false: Text saying 'campus.edu/reset' inside an email can still link to a completely different external web address.",
                options=(
                    QuizOptionSpec("true", "True — hyperlink text can differ from its real destination URL"),
                    QuizOptionSpec("false", "False — email apps reject mismatched hyperlink labels"),
                ),
                correct_option_id="true",
                explanation="HTML links can show harmless-looking text while pointing anywhere. Always inspect the destination preview before clicking.",
            ),
            QuizQuestionSpec(
                id="phish_q6",
                question_type="scenario",
                topic_tag="Campus password policy",
                prompt="An attachment claims you must open an Excel macro file to view your exam room assignment. What should you do?",
                options=(
                    QuizOptionSpec("a", "Enable macros just long enough to read the room number"),
                    QuizOptionSpec("b", "Forward the attachment to your hostel chat group"),
                    QuizOptionSpec("c", "Do not enable macros; check the official notice board or report the file to IT Security"),
                    QuizOptionSpec("d", "Rename the extension before opening"),
                ),
                correct_option_id="c",
                explanation="Official timetables never require enabling macro scripts; report suspicious unexpected attachments immediately.",
            ),
        ),
    ),
    # -----------------------------------------------------------------------
    # 2. Safe password practices
    # -----------------------------------------------------------------------
    AwarenessModuleSpec(
        slug="passwords",
        order=2,
        title="Safe password practices",
        subtitle="Build memorable long passphrases and avoid single-password reuse across campus and personal accounts.",
        illustration_key="passwords",
        topic_category="account_security",
        estimated_minutes=4,
        learning_objectives=(
            "Understand why password reuse puts campus portals at risk when outside sites suffer leaks.",
            "Create long, memorable passphrases instead of predictable campus patterns.",
            "Store credentials safely without sharing them on sticky notes or chat apps.",
        ),
        explanation_sections=(
            {
                "heading": "Why length beats tricky substitutions",
                "body": (
                    "Predictable tweaks like 'Campus@2026!' are guessed rapidly by automated tools. A random four-word "
                    "passphrase such as 'copper-banyan-notebook-47' is easier to remember and far harder to crack."
                ),
            },
            {
                "heading": "The danger of reusing one password",
                "body": (
                    "If an external gaming forum or shopping site exposes leaked credentials, attackers test those exact "
                    "email-password combinations on university SSO portals ('credential stuffing'). Give your university "
                    "account a completely unique password."
                ),
            },
        ),
        campus_example={
            "scenario_title": "Reused hostel Wi-Fi password",
            "sender_or_context": "Campus account hygiene advisory",
            "excerpt": (
                "A student uses the same password ('RollNo#2025') for a public giveaway site and their university "
                "email. When the giveaway site exposes passwords, automated sign-ins target their campus portal."
            ),
            "red_flags": [
                "Incorporates roll number or graduation year directly.",
                "Shared identically across external recreational sites and campus SSO.",
            ],
            "safe_response": "Use a dedicated passphrase of 14+ characters for your institutional email and keep it separate from every external site.",
        },
        key_takeaways=(
            "Length matters most: aim for 14+ characters using distinct passphrases.",
            "Never reuse your university password on external shopping, social, or club sites.",
            "Update immediately and report if you suspect exposure on another platform.",
        ),
        questions=(
            QuizQuestionSpec(
                id="pass_q1",
                question_type="multiple_choice",
                topic_tag="Passphrase strength",
                prompt="Which password pattern provides the strongest everyday protection?",
                options=(
                    QuizOptionSpec("a", "Your roll number plus your birth year (e.g., CS20262004)"),
                    QuizOptionSpec("b", "P@ssword123!"),
                    QuizOptionSpec("c", "Four unrelated words plus a number unique to that account (e.g., lantern-mango-river-84)"),
                    QuizOptionSpec("d", "The same 8-character word everywhere so you never forget it"),
                ),
                correct_option_id="c",
                explanation="Long passphrases combining unrelated words resist brute-force guessing far better than short substitutions like P@ssword123!.",
            ),
            QuizQuestionSpec(
                id="pass_q2",
                question_type="true_false",
                topic_tag="Password reuse",
                prompt="True or false: Reusing your campus email password on an outside food-delivery app is harmless as long as the password is 10 characters long.",
                options=(
                    QuizOptionSpec("true", "True — 10 characters makes reuse safe"),
                    QuizOptionSpec("false", "False — a breach at the outside app lets attackers try it on your campus login"),
                ),
                correct_option_id="false",
                explanation="Credential stuffing automatically replays leaked external passwords against university portals.",
            ),
            QuizQuestionSpec(
                id="pass_q3",
                question_type="scenario",
                topic_tag="Shared passwords",
                prompt="A lab partner needs to submit a joint assignment while you are away and asks for your portal password. What should you do?",
                options=(
                    QuizOptionSpec("a", "Text them the password and change it next month"),
                    QuizOptionSpec("b", "Never share your password; ask the instructor about shared group submission features or upload your part independently"),
                    QuizOptionSpec("c", "Save your password in a shared cloud document"),
                    QuizOptionSpec("d", "Email your password using CC to prove authorization"),
                ),
                correct_option_id="b",
                explanation="Personal credentials must never be shared; shared passwords violate accountability and risk unauthorized access.",
            ),
            QuizQuestionSpec(
                id="pass_q4",
                question_type="multiple_choice",
                topic_tag="Password managers",
                prompt="What is the safest way to manage unique passwords for dozens of academic and personal services?",
                options=(
                    QuizOptionSpec("a", "Write them on a note taped under your keyboard"),
                    QuizOptionSpec("b", "Keep one spreadsheet named passwords.xlsx on desktop"),
                    QuizOptionSpec("c", "Use a reputable encrypted password manager protected by a strong master passphrase"),
                    QuizOptionSpec("d", "Send them to yourself in a messaging chat"),
                ),
                correct_option_id="c",
                explanation="Password managers let every site have a distinct random password while you memorize only one strong master passphrase.",
            ),
            QuizQuestionSpec(
                id="pass_q5",
                question_type="true_false",
                topic_tag="IT password requests",
                prompt="True or false: University IT administrators need your current password by email before they can reset an account lockout.",
                options=(
                    QuizOptionSpec("true", "True — IT needs your old password to unlock accounts"),
                    QuizOptionSpec("false", "False — legitimate IT staff never ask for your current password"),
                ),
                correct_option_id="false",
                explanation="Legitimate support teams use administrative reset workflows and never ask users to disclose existing passwords.",
            ),
            QuizQuestionSpec(
                id="pass_q6",
                question_type="scenario",
                topic_tag="Suspected exposure",
                prompt="You accidentally typed your university password into a lookalike site before realizing something looked wrong. What should you do immediately?",
                options=(
                    QuizOptionSpec("a", "Wait to see if anything strange happens first"),
                    QuizOptionSpec("b", "Log into the official portal immediately, change your password, review active sessions, and submit a report"),
                    QuizOptionSpec("c", "Clear browser history and do nothing else"),
                    QuizOptionSpec("d", "Keep the same password and turn off email alerts"),
                ),
                correct_option_id="b",
                explanation="Rapidly changing the password, invalidating sessions, and reporting enables campus defenders to block unauthorized logins.",
            ),
        ),
    ),
    # -----------------------------------------------------------------------
    # 3. Multi-factor authentication
    # -----------------------------------------------------------------------
    AwarenessModuleSpec(
        slug="mfa",
        order=3,
        title="Multi-factor authentication",
        subtitle="Protect accounts even when passwords leak, and spot MFA prompt-bombing fatigue tricks.",
        illustration_key="mfa",
        topic_category="account_security",
        estimated_minutes=4,
        learning_objectives=(
            "Understand how second-factor checks block stolen password sign-ins.",
            "Recognize MFA fatigue attacks involving repeated unexpected push prompts.",
            "Avoid sharing 6-digit OTP verification codes with anyone.",
        ),
        explanation_sections=(
            {
                "heading": "Why passwords alone are no longer enough",
                "body": (
                    "Multi-factor authentication pairs something you know (your passphrase) with something you have "
                    "(an authenticator app or security key). Even if someone guesses your password, missing the second "
                    "factor stops most unauthorized logins."
                ),
            },
            {
                "heading": "Stop MFA prompt bombing immediately",
                "body": (
                    "If your phone buzzes repeatedly at 2:00 AM with sign-in approval notifications you did not initiate, "
                    "someone already holds your password. Never tap 'Approve' just to stop the notifications—deny the prompt, "
                    "change your password, and report the event."
                ),
            },
        ),
        campus_example={
            "scenario_title": "Late-night repeated push prompts",
            "sender_or_context": "23:40 · Hostel residential study hour",
            "excerpt": (
                "An authenticator notification asks 'Approve sign-in to Student Portal?' four times in two minutes "
                "while your laptop is closed inside your bag."
            ),
            "red_flags": [
                "You are not actively trying to sign in.",
                "Multiple rapid approval requests attempt to wear down your attention.",
            ],
            "safe_response": "Tap Deny / Not Me, reset your campus password right away, and alert Security via Incident Reporting.",
        },
        key_takeaways=(
            "Enable app-based MFA on university email and financial accounts.",
            "Never tap Approve on an unexpected sign-in prompt—not even once.",
            "Never read out or message a 6-digit OTP to someone calling from 'IT support'.",
        ),
        questions=(
            QuizQuestionSpec(
                id="mfa_q1",
                question_type="multiple_choice",
                topic_tag="MFA factors",
                prompt="Which pair correctly represents two genuinely different authentication factors?",
                options=(
                    QuizOptionSpec("a", "A password plus your mother's maiden name"),
                    QuizOptionSpec("b", "A passphrase (knowledge) plus an authenticator app code (possession)"),
                    QuizOptionSpec("c", "Two different passwords typed back to back"),
                    QuizOptionSpec("d", "Your student ID number plus your birthday"),
                ),
                correct_option_id="b",
                explanation="True MFA combines independent categories: something you know and something you have (or biometrically are).",
            ),
            QuizQuestionSpec(
                id="mfa_q2",
                question_type="scenario",
                topic_tag="MFA prompt fatigue",
                prompt="You receive five unexpected MFA push alerts while asleep. What does that indicate, and what should you do?",
                options=(
                    QuizOptionSpec("a", "A harmless server sync—approve it once so notifications stop"),
                    QuizOptionSpec("b", "Someone likely has your password and is waiting for an accidental approval—deny the prompts and change your password"),
                    QuizOptionSpec("c", "Turn off MFA permanently in settings"),
                    QuizOptionSpec("d", "Restart your phone and ignore it"),
                ),
                correct_option_id="b",
                explanation="Repeated unsolicited prompts are a classic MFA fatigue attack implying your password has already been exposed.",
            ),
            QuizQuestionSpec(
                id="mfa_q3",
                question_type="true_false",
                topic_tag="OTP secrecy",
                prompt="True or false: It is safe to tell a caller claiming to be from campus IT helpdesk your 6-digit SMS OTP so they can verify your identity.",
                options=(
                    QuizOptionSpec("true", "True — IT staff use your SMS OTP to confirm tickets"),
                    QuizOptionSpec("false", "False — sharing your OTP hands over immediate account access"),
                ),
                correct_option_id="false",
                explanation="One-time passcodes act as keys to your session or reset flow—anyone asking for them is attempting takeover.",
            ),
            QuizQuestionSpec(
                id="mfa_q4",
                question_type="multiple_choice",
                topic_tag="MFA method preference",
                prompt="Among these options, which second factor is generally most resilient against SIM-swap tricks?",
                options=(
                    QuizOptionSpec("a", "An authenticator app (TOTP) or hardware security key"),
                    QuizOptionSpec("b", "Security questions about your favorite color"),
                    QuizOptionSpec("c", "Plain SMS text codes alone"),
                    QuizOptionSpec("d", "No MFA when using hostel Wi-Fi"),
                ),
                correct_option_id="a",
                explanation="Authenticator apps (TOTP) and FIDO2 hardware security keys do not rely on carrier SMS routing, protecting against SIM-swap theft; hardware security keys additionally defend against phishing proxy sites.",
            ),
            QuizQuestionSpec(
                id="mfa_q5",
                question_type="true_false",
                topic_tag="Recovery backup codes",
                prompt="True or false: One-time MFA backup recovery codes should be stored offline or in an encrypted vault in case you lose your phone.",
                options=(
                    QuizOptionSpec("true", "True — safe backup codes avoid lockouts without weakening MFA"),
                    QuizOptionSpec("false", "False — never save backup codes anywhere"),
                ),
                correct_option_id="true",
                explanation="Keeping backup codes secured offline or encrypted preserves safe recovery if a device breaks or goes missing.",
            ),
            QuizQuestionSpec(
                id="mfa_q6",
                question_type="scenario",
                topic_tag="Unexpected OTP reset",
                prompt="You receive an unsolicited password-reset OTP email while browsing the library. You did not request a reset. What is safest?",
                options=(
                    QuizOptionSpec("a", "Ignore it completely even if it repeats"),
                    QuizOptionSpec("b", "Click the link inside the email to cancel the reset"),
                    QuizOptionSpec("c", "Do not share the code; check recent login activity via the official portal directly"),
                    QuizOptionSpec("d", "Forward the OTP email to classmates to ask if they got one too"),
                ),
                correct_option_id="c",
                explanation="Never forward OTPs or follow embedded reset links; inspect login history safely from the real portal.",
            ),
        ),
    ),
    # -----------------------------------------------------------------------
    # 4. QR code safety
    # -----------------------------------------------------------------------
    AwarenessModuleSpec(
        slug="qr_safety",
        order=4,
        title="QR code safety",
        subtitle="Verify destination URLs and payment direction before scanning campus posters or stickers.",
        illustration_key="qr_safety",
        topic_category="payments_qr",
        estimated_minutes=3,
        learning_objectives=(
            "Spot physical QR sticker tampering on notice boards, canteens, and parking booths.",
            "Distinguish receiving money from authorizing an outgoing payment in QR apps.",
            "Always preview decoded URLs before opening links from QR posters.",
        ),
        explanation_sections=(
            {
                "heading": "You never scan a QR code to RECEIVE money",
                "body": (
                    "One of the most frequent campus marketplace scams claims a buyer will send payment for your textbook "
                    "once you scan their QR code and enter your UPI PIN. Remember: scanning a payment QR and entering "
                    "your PIN ALWAYS sends money OUT of your account."
                ),
            },
            {
                "heading": "Physical sticker overlays & destination checks",
                "body": (
                    "Anyone can paste a replacement QR sticker on a bus-pass poster or library feedback stand. Always run "
                    "your finger lightly along pasted stickers for tampering and check the preview domain in your camera "
                    "banner before tapping."
                ),
            },
        ),
        campus_example={
            "scenario_title": "Tampered hostel poster & buyer QR trick",
            "sender_or_context": "Campus buy-sell classifieds chat",
            "excerpt": (
                "'I paid ₹1,500 for your calculator—scan this QR code and enter your PIN so the cash credits "
                "immediately.' Meanwhile, a glossy sticker covers a QR code on the canteen table."
            ),
            "red_flags": [
                "Claims you must enter a UPI PIN to receive funds.",
                "Decoded QR points to an external shortener like tinyurl-pay.example.test.",
            ],
            "safe_response": "Reject any QR/PIN step requested to receive money, and verify official payment URLs before confirming.",
        },
        key_takeaways=(
            "Entering your PIN after scanning a QR code sends money—it never receives money.",
            "Check physical QR posters for pasted sticker overlays.",
            "Verify the decoded domain preview before tapping to open any QR link.",
        ),
        questions=(
            QuizQuestionSpec(
                id="qr_q1",
                question_type="true_false",
                topic_tag="Receive vs pay QR",
                prompt="True or false: To receive a textbook refund from a buyer online, you sometimes must scan their QR code and enter your UPI PIN.",
                options=(
                    QuizOptionSpec("true", "True — some apps require PIN authorization to accept money"),
                    QuizOptionSpec("false", "False — entering a UPI PIN always authorizes sending money out"),
                ),
                correct_option_id="false",
                explanation="Receiving money never requires scanning a QR code or typing your UPI PIN.",
            ),
            QuizQuestionSpec(
                id="qr_q2",
                question_type="scenario",
                topic_tag="Poster sticker tampering",
                prompt="At a campus fest stall, a QR poster has a slightly misaligned extra paper sticker pasted squarely over the printed QR. What should you do?",
                options=(
                    QuizOptionSpec("a", "Scan it quickly so the queue keeps moving"),
                    QuizOptionSpec("b", "Alert the organizer or volunteer and avoid scanning until verified"),
                    QuizOptionSpec("c", "Enter half your payment first to test it"),
                    QuizOptionSpec("d", "Take a photo and share it publicly as safe"),
                ),
                correct_option_id="b",
                explanation="Overlay stickers ('quishing' / QR replacement) can divert student fee payments or open spoofed logins.",
            ),
            QuizQuestionSpec(
                id="qr_q3",
                question_type="multiple_choice",
                topic_tag="QR link preview",
                prompt="When scanning a QR code for a campus survey, your phone previews https://bit-redirect.example.test/form9. What should you verify?",
                options=(
                    QuizOptionSpec("a", "Tap immediately because survey apps always use random domains"),
                    QuizOptionSpec("b", "Verify with the event organizer or look for an official institutional URL"),
                    QuizOptionSpec("c", "Sign in with your university email password if the first page asks for it"),
                    QuizOptionSpec("d", "Turn off screen lock first so it opens smoothly"),
                ),
                correct_option_id="b",
                explanation="Unfamiliar shortened or external URLs can mask credential harvesters; confirm official event links first.",
            ),
            QuizQuestionSpec(
                id="qr_q4",
                question_type="multiple_choice",
                topic_tag="Merchant name check",
                prompt="After scanning a verified canteen QR code, what detail should you inspect BEFORE entering your PIN?",
                options=(
                    QuizOptionSpec("a", "Whether the merchant name shown matches the actual vendor"),
                    QuizOptionSpec("b", "Only the background color of the QR frame"),
                    QuizOptionSpec("c", "Your mobile battery percentage"),
                    QuizOptionSpec("d", "Nothing—scanning auto-verifies the recipient"),
                ),
                correct_option_id="a",
                explanation="Always read the registered recipient/merchant name and exact rupee amount displayed by your UPI app before entering a PIN.",
            ),
            QuizQuestionSpec(
                id="qr_q5",
                question_type="true_false",
                topic_tag="QR login scams",
                prompt="True or false: QR codes received inside unsolicited WhatsApp/email PDFs claiming 'KYC suspension' are a safe way to update bank details.",
                options=(
                    QuizOptionSpec("true", "True — PDFs protect QR codes from tampering"),
                    QuizOptionSpec("false", "False — unsolicited 'KYC update' QRs commonly lead to phishing or debit scams"),
                ),
                correct_option_id="false",
                explanation="Never scan unsolicited KYC/prize QR codes from emails or chat PDFs; contact official support directly.",
            ),
            QuizQuestionSpec(
                id="qr_q6",
                question_type="scenario",
                topic_tag="Fake Wi-Fi QR poster",
                prompt="A flyer taped near a café desk says 'Scan QR for Free High-Speed Guest Wi-Fi' and then prompts for your campus login password. What happened?",
                options=(
                    QuizOptionSpec("a", "Standard campus onboarding"),
                    QuizOptionSpec("b", "Potential rogue QR captive portal attempting to harvest campus credentials"),
                    QuizOptionSpec("c", "Automatic speed boost"),
                    QuizOptionSpec("d", "Normal library printer setup"),
                ),
                correct_option_id="b",
                explanation="Never enter institutional credentials into unknown captive portals reached via taped guest flyers.",
            ),
        ),
    ),
    # -----------------------------------------------------------------------
    # 5. Safe online payments and UPI awareness
    # -----------------------------------------------------------------------
    AwarenessModuleSpec(
        slug="upi_payments",
        order=5,
        title="Safe online payments and UPI awareness",
        subtitle="Protect against fake payment screenshots, collect-request traps, and advance-fee scams.",
        illustration_key="upi_payments",
        topic_category="payments_qr",
        estimated_minutes=4,
        learning_objectives=(
            "Identify fake 'money sent' SMS templates and edited payment screenshots.",
            "Understand UPI Collect Requests vs direct credits.",
            "Spot internship, exam-seat, and hostel booking advance-fee demands.",
        ),
        explanation_sections=(
            {
                "heading": "Approve Collect Requests only when YOU owe money",
                "body": (
                    "Payment apps support incoming 'Pay / Collect' requests that look like an alert banner. Tapping "
                    "'Pay' and entering your PIN sends funds immediately. Verify every popup wording carefully—never "
                    "type your PIN when someone claims they are paying YOU."
                ),
            },
            {
                "heading": "Fake payment screenshots & 'advance fee' internships",
                "body": (
                    "Legitimate university internships or scholarships do not demand a ₹500–₹2,000 'verification deposit' "
                    "over personal UPI IDs. Also verify actual bank balance/passbook inside your official payment app instead "
                    "of trusting forwarded SMS alerts or cropped confirmation images."
                ),
            },
        ),
        campus_example={
            "scenario_title": "Fake internship registration deposit",
            "sender_or_context": "hr-talent@internship-offer.example.test",
            "excerpt": (
                "'Congratulations! Pay a refundable ₹950 laptop security fee via UPI collect request within "
                "30 minutes to finalize your summer internship seat.'"
            ),
            "red_flags": [
                "Unexpected fee demanded before onboarding or stipend.",
                "Urgent 30-minute timer pushing unverified payment.",
            ],
            "safe_response": "Refuse payment, verify openings with your campus Placement Cell, and report the offer email.",
        },
        key_takeaways=(
            "Your UPI PIN is strictly for sending money out—never for receiving funds.",
            "Verify credits inside your own banking/UPI history rather than relying on SMS text or screenshots.",
            "Legitimate scholarships and internships never require security deposits to personal accounts.",
        ),
        questions=(
            QuizQuestionSpec(
                id="upi_q1",
                question_type="scenario",
                topic_tag="UPI collect request trap",
                prompt="You listed a cycle for sale. A buyer sends an app notification saying '₹4,000 Collect Request — Enter PIN to accept'. What actually happens if you enter your PIN?",
                options=(
                    QuizOptionSpec("a", "₹4,000 is credited to your bank account"),
                    QuizOptionSpec("b", "₹4,000 is DEBITED from your bank account to the sender"),
                    QuizOptionSpec("c", "It validates your KYC status only"),
                    QuizOptionSpec("d", "The amount stays held in escrow cleanly"),
                ),
                correct_option_id="b",
                explanation="In UPI apps, approving a Collect / Pay Request and entering your UPI PIN authorizes an outgoing transfer from your bank account—never approve a request or enter your PIN to receive money.",
            ),
            QuizQuestionSpec(
                id="upi_q2",
                question_type="multiple_choice",
                topic_tag="Verification of credit",
                prompt="A stranger shows a WhatsApp screenshot saying they sent ₹2,500 by mistake and urges you to transfer it back right now. What should you check first?",
                options=(
                    QuizOptionSpec("a", "Return the money quickly so you don't look rude"),
                    QuizOptionSpec("b", "Trust the green checkmark screenshot"),
                    QuizOptionSpec("c", "Check your actual transaction ledger inside your official bank/UPI app independently"),
                    QuizOptionSpec("d", "Send ₹1 first to test the connection"),
                ),
                correct_option_id="c",
                explanation="Edited payment screenshots and spoofed SMS messages are very easy to fake; always verify actual balance inside your bank app.",
            ),
            QuizQuestionSpec(
                id="upi_q3",
                question_type="true_false",
                topic_tag="Advance fee scams",
                prompt="True or false: Reputable scholarship awards commonly ask students to pay a small 'processing fee' via gift card or personal UPI first.",
                options=(
                    QuizOptionSpec("true", "True — processing fees are standard for grants"),
                    QuizOptionSpec("false", "False — advance-fee demands are a classic fraud indicator"),
                ),
                correct_option_id="false",
                explanation="Legitimate scholarships never require upfront gift cards, crypto transfers, or personal UPI deposits to disburse funds.",
            ),
            QuizQuestionSpec(
                id="upi_q4",
                question_type="multiple_choice",
                topic_tag="Screen sharing danger",
                prompt="A caller claiming to fix a failed semester fee payment asks you to install a remote screen-sharing app and open your banking app. What is the risk?",
                options=(
                    QuizOptionSpec("a", "They can view OTPs, balances, and guide or hijack transactions in real time"),
                    QuizOptionSpec("b", "Screen-sharing apps cannot display banking notifications"),
                    QuizOptionSpec("c", "They speed up bank clearing"),
                    QuizOptionSpec("d", "Zero risk if you mute your microphone"),
                ),
                correct_option_id="a",
                explanation="Never run remote-access/screen-sharing tools during unsolicited payment support calls.",
            ),
            QuizQuestionSpec(
                id="upi_q5",
                question_type="true_false",
                topic_tag="PIN vs password",
                prompt="True or false: Sharing your UPI ID (like name@bank) lets someone send you money, while sharing your UPI PIN must never happen.",
                options=(
                    QuizOptionSpec("true", "True — your public VPA receives payments safely without your PIN"),
                    QuizOptionSpec("false", "False — senders need your PIN too to credit money"),
                ),
                correct_option_id="true",
                explanation="Your VPA/UPI ID only routes incoming transfers; your secret PIN authorizes outgoing debits.",
            ),
            QuizQuestionSpec(
                id="upi_q6",
                question_type="scenario",
                topic_tag="Emergency friend payment",
                prompt="A classmate's messaging account suddenly texts: 'Emergency at hospital—UPI ₹3,000 to this unfamiliar number right away, I'll repay tonight.' What should you do?",
                options=(
                    QuizOptionSpec("a", "Transfer immediately without confirming"),
                    QuizOptionSpec("b", "Call your classmate on their normal voice number or verify in person first"),
                    QuizOptionSpec("c", "Share their login details with others"),
                    QuizOptionSpec("d", "Send ₹1,500 as a compromise"),
                ),
                correct_option_id="b",
                explanation="Messaging accounts are frequently hijacked to run urgent money requests; always verify out-of-band by phone or in person.",
            ),
        ),
    ),
    # -----------------------------------------------------------------------
    # 6. Social engineering awareness
    # -----------------------------------------------------------------------
    AwarenessModuleSpec(
        slug="social_engineering",
        order=6,
        title="Social engineering awareness",
        subtitle="Defend against authority impersonation, pretext calls, and emotional manipulation.",
        illustration_key="social_engineering",
        topic_category="phishing_scams",
        estimated_minutes=4,
        learning_objectives=(
            "Recognize pretexting scams pretending to be your HOD, Principal, or IT Helpdesk.",
            "Slow down when fear, flattery, or secrecy is used to bypass verification.",
            "Confirm unusual requests through an independent known channel.",
        ),
        explanation_sections=(
            {
                "heading": "Authority & secrecy are red flags",
                "body": (
                    "Social engineers exploit trust and hierarchy—impersonating a Department Head or Principal who is "
                    "'stuck in a conference' and needs discreet gift cards or quick bank transfers right now. Secrecy ('don't call, I am in a meeting') prevents you from double-checking."
                ),
            },
            {
                "heading": "Verify out-of-band before acting",
                "body": (
                    "Never trust the reply button or phone number printed inside a suspicious message. Instead, walk to "
                    "the department office or call the official directory number you already know."
                ),
            },
        ),
        campus_example={
            "scenario_title": "Impersonated HOD gift-card message",
            "sender_or_context": "Unverified chat message claiming to be Dr. Sharma",
            "excerpt": (
                "'Hi, I'm in a committee briefing and can't take calls. Please pick up 4 digital gift vouchers "
                "for our guest speakers urgently—keep this confidential until evening.'"
            ),
            "red_flags": [
                "Urges secrecy and explicitly asks you NOT to verify by phone.",
                "Requests untraceable gift cards or urgent personal transfers.",
            ],
            "safe_response": "Do not purchase anything. Contact the HOD using the official faculty email/extension and report the impersonation.",
        },
        key_takeaways=(
            "Authority + urgency + confidentiality ('don't verify by phone') is a classic pretext signal.",
            "Always confirm sensitive money or data requests through an independent, trusted channel.",
            "Never share personal student rosters or campus records via unverified external requests.",
        ),
        questions=(
            QuizQuestionSpec(
                id="soc_q1",
                question_type="scenario",
                topic_tag="Authority impersonation",
                prompt="An email using the Dean's name asks a student coordinator to buy digital gift cards discreetly because 'my card failed during a summit'. How should the coordinator respond?",
                options=(
                    QuizOptionSpec("a", "Buy one card first to be helpful"),
                    QuizOptionSpec("b", "Reply directly asking for proof"),
                    QuizOptionSpec("c", "Verify directly through the official office phone/person and do not purchase gift cards"),
                    QuizOptionSpec("d", "Share personal bank details so the Dean's assistant can wire funds"),
                ),
                correct_option_id="c",
                explanation="Executive/faculty gift-card pretexts rely on deference and urgency; out-of-band verification neutralizes them immediately.",
            ),
            QuizQuestionSpec(
                id="soc_q2",
                question_type="multiple_choice",
                topic_tag="Secrecy tactic",
                prompt="Why do social engineers frequently add lines like 'I am in a meeting, do not call me'?",
                options=(
                    QuizOptionSpec("a", "To save campus phone minutes"),
                    QuizOptionSpec("b", "To block you from doing an independent voice or in-person verification check"),
                    QuizOptionSpec("c", "Because instant messaging uses higher encryption"),
                    QuizOptionSpec("d", "To comply with exam hall etiquette"),
                ),
                correct_option_id="b",
                explanation="Isolating the target from independent verification is one of the strongest warning signs of impersonation.",
            ),
            QuizQuestionSpec(
                id="soc_q3",
                question_type="true_false",
                topic_tag="Public social info",
                prompt="True or false: Public posts showing your hostel room number, class schedule, and staff names can help attackers craft convincing personalized pretexts.",
                options=(
                    QuizOptionSpec("true", "True — attackers combine public campus details to sound authentic"),
                    QuizOptionSpec("false", "False — small public facts cannot help social engineering"),
                ),
                correct_option_id="true",
                explanation="Mentioning real professor names, lab timetables, or hostel wings creates false familiarity; verify regardless of how much detail a sender knows.",
            ),
            QuizQuestionSpec(
                id="soc_q4",
                question_type="multiple_choice",
                topic_tag="Out-of-band verification",
                prompt="If a suspicious caller claims to be from Bank Fraud Security and asks you to read back a code, what is 'out-of-band verification'?",
                options=(
                    QuizOptionSpec("a", "Hanging up and calling the official number printed on the back of your debit card or bank app"),
                    QuizOptionSpec("b", "Calling back the exact number shown on incoming caller ID"),
                    QuizOptionSpec("c", "Giving your date of birth first so they prove who they are"),
                    QuizOptionSpec("d", "Switching from voice to WhatsApp with the same caller"),
                ),
                correct_option_id="a",
                explanation="Caller ID can be spoofed; calling an independently known official number establishes a trustworthy channel.",
            ),
            QuizQuestionSpec(
                id="soc_q5",
                question_type="true_false",
                topic_tag="Tailgating awareness",
                prompt="True or false: Holding a secure server-room or lab badge door open for an unfamiliar person carrying coffee without verifying badge/escort permission can weaken physical campus security.",
                options=(
                    QuizOptionSpec("true", "True — politeness shouldn't bypass restricted facility badge checks"),
                    QuizOptionSpec("false", "False — digital locks alone prevent any risk"),
                ),
                correct_option_id="true",
                explanation="Physical social engineering ('tailgating') uses social politeness to access restricted labs or network closets.",
            ),
            QuizQuestionSpec(
                id="soc_q6",
                question_type="scenario",
                topic_tag="Student directory harvest",
                prompt="Someone messaging on behalf of an 'External Event Partner' asks you to export and email a CSV of 200 classmates' personal phone numbers and emails. What should you do?",
                options=(
                    QuizOptionSpec("a", "Send it if they include a nice sponsor banner"),
                    QuizOptionSpec("b", "Decline to share classmate personal data without official administrative approval"),
                    QuizOptionSpec("c", "Remove names and send only phone numbers"),
                    QuizOptionSpec("d", "Post the CSV publicly on a link so organizers can pick what they need"),
                ),
                correct_option_id="b",
                explanation="Student contact lists are personal data and enable mass phishing/smishing waves if shared improperly.",
            ),
        ),
    ),
    # -----------------------------------------------------------------------
    # 7. Public Wi-Fi and device safety
    # -----------------------------------------------------------------------
    AwarenessModuleSpec(
        slug="wifi_device_safety",
        order=7,
        title="Public Wi-Fi and device safety",
        subtitle="Stay safe on cafe hotspots, shared library kiosks, and unattended campus laptops.",
        illustration_key="wifi_device_safety",
        topic_category="social_device",
        estimated_minutes=4,
        learning_objectives=(
            "Sign out cleanly and avoid saving credentials on shared library or lab machines.",
            "Recognize risks of open public Wi-Fi and rogue 'Free Campus Guest' networks.",
            "Protect unattended laptops and phones with fast screen locks and updates.",
        ),
        explanation_sections=(
            {
                "heading": "Shared lab & library computers keep browser sessions",
                "body": (
                    "Leaving your campus email or banking tab open on a library kiosk lets the next student read your "
                    "messages or submit forms as you. Always use Private/Incognito windows on shared machines, decline "
                    "'Save Password', and click Sign Out before standing up."
                ),
            },
            {
                "heading": "Open Wi-Fi & rogue hotspot names",
                "body": (
                    "Unsecured café or transit networks can expose unencrypted traffic or fake captive logins. Prefer "
                    "your university's authenticated campus Wi-Fi or mobile hotspot for sensitive tasks, keep OS/browser "
                    "updates current, and lock your screen whenever stepping away."
                ),
            },
        ),
        campus_example={
            "scenario_title": "Library terminal left signed in",
            "sender_or_context": "Commons West study kiosk",
            "excerpt": (
                "After printing an assignment before a 2:00 PM lecture, a student closes the browser tab without "
                "signing out, and 'Remember me' keeps their portal session alive for the next user."
            ),
            "red_flags": [
                "Clicked 'Save password' in shared browser prompt.",
                "Left active session open on shared terminal.",
            ],
            "safe_response": "Always use private browsing on shared workstations, log out explicitly, and enable short auto-lock on personal devices.",
        },
        key_takeaways=(
            "Never save passwords or stay signed in on library or computer-lab machines.",
            "Lock your laptop/phone even during a 2-minute trip to get water or printouts.",
            "Confirm network names and stick to official university Wi-Fi or mobile data for sensitive logins.",
        ),
        questions=(
            QuizQuestionSpec(
                id="wifi_q1",
                question_type="scenario",
                topic_tag="Shared kiosk hygiene",
                prompt="You need to print an urgent form from a shared Computer Lab PC. What habit keeps your campus account safest?",
                options=(
                    QuizOptionSpec("a", "Tick 'Stay signed in' so it loads faster next week"),
                    QuizOptionSpec("b", "Use a Private/Incognito window, click Sign Out when finished, and close all browser windows"),
                    QuizOptionSpec("c", "Minimize the browser window when done"),
                    QuizOptionSpec("d", "Save your document and password on the desktop"),
                ),
                correct_option_id="b",
                explanation="Private browsing prevents cookies/history retention, and explicit Sign Out invalidates the session cleanly.",
            ),
            QuizQuestionSpec(
                id="wifi_q2",
                question_type="true_false",
                topic_tag="Rogue Wi-Fi hotspots",
                prompt="True or false: An open Wi-Fi network named 'Campus_Free_WiFi_5G' in a coffee shop automatically belongs to your university.",
                options=(
                    QuizOptionSpec("true", "True — only university routers can advertise that name"),
                    QuizOptionSpec("false", "False — anyone can create a hotspot with any Wi-Fi name"),
                ),
                correct_option_id="false",
                explanation="Wi-Fi SSID names can be set to anything ('Evil Twin' hotspots); verify official campus network instructions.",
            ),
            QuizQuestionSpec(
                id="wifi_q3",
                question_type="multiple_choice",
                topic_tag="USB charging & drives",
                prompt="You find an unlabeled USB drive sitting on a lecture hall desk. What is the safest action?",
                options=(
                    QuizOptionSpec("a", "Plug it into a library computer to see who owns it"),
                    QuizOptionSpec("b", "Plug it into your own laptop with Wi-Fi off"),
                    QuizOptionSpec("c", "Do not plug it in; hand it in to Campus Lost & Found or IT Support"),
                    QuizOptionSpec("d", "Format it and reuse it immediately"),
                ),
                correct_option_id="c",
                explanation="Unknown USB drives can run malicious autoplay payloads or impersonate keyboards ('BadUSB'). Never plug unknown drives into devices.",
            ),
            QuizQuestionSpec(
                id="wifi_q4",
                question_type="true_false",
                topic_tag="Software updates",
                prompt="True or false: Installing browser and operating system security updates promptly closes known vulnerabilities exploited by malicious links.",
                options=(
                    QuizOptionSpec("true", "True — timely patching closes documented security bugs"),
                    QuizOptionSpec("false", "False — updates only change visual icons"),
                ),
                correct_option_id="true",
                explanation="Keeping browsers, phones, and laptops patched blocks publicly documented exploits.",
            ),
            QuizQuestionSpec(
                id="wifi_q5",
                question_type="multiple_choice",
                topic_tag="Screen auto-lock",
                prompt="When studying in the hostel common room or library, what screen-lock timeout balances usability and safety best?",
                options=(
                    QuizOptionSpec("a", "Turn off screen lock completely"),
                    QuizOptionSpec("b", "Wait 2 hours before locking"),
                    QuizOptionSpec("c", "Short automatic lock (1–2 minutes) plus pressing Win+L / Cmd+Ctrl+Q whenever standing up"),
                    QuizOptionSpec("d", "Only lock when shutting down at night"),
                ),
                correct_option_id="c",
                explanation="Quick manual locking when stepping away prevents casual physical access in seconds.",
            ),
            QuizQuestionSpec(
                id="wifi_q6",
                question_type="scenario",
                topic_tag="Public banking choice",
                prompt="You are at a busy train station and need to make a fee transfer, where only an unencrypted open Wi-Fi network is available. What is safest?",
                options=(
                    QuizOptionSpec("a", "Complete the transfer over the open Wi-Fi anyway"),
                    QuizOptionSpec("b", "Switch briefly to your mobile cellular data (4G/5G) for the transaction"),
                    QuizOptionSpec("c", "Borrow a stranger's phone to log into your bank"),
                    QuizOptionSpec("d", "Disable HTTPS verification if a warning pops up"),
                ),
                correct_option_id="b",
                explanation="Mobile cellular data avoids shared open Wi-Fi exposure on untrusted public networks.",
            ),
        ),
    ),
    # -----------------------------------------------------------------------
    # 8. Reporting suspicious campus activity
    # -----------------------------------------------------------------------
    AwarenessModuleSpec(
        slug="incident_reporting",
        order=8,
        title="Reporting suspicious campus activity",
        subtitle="Know what evidence helps campus security respond quickly—and why early reporting protects classmates.",
        illustration_key="incident_reporting",
        topic_category="social_device",
        estimated_minutes=3,
        learning_objectives=(
            "Know what details make an incident report genuinely actionable (URL, screenshot, timing).",
            "Recognize harassment, threats, and extortion as reportable safety incidents.",
            "Understand how your single early report protects dozens of fellow students.",
        ),
        explanation_sections=(
            {
                "heading": "Why early reports help your entire department",
                "body": (
                    "One student who scans a suspicious scholarship email and submits an incident gives campus defenders "
                    "time to correlate the link (M4 Threat Graph) and issue an advisory before the same campaign reaches "
                    "every hostel and classroom."
                ),
            },
            {
                "heading": "No blame if you already clicked",
                "body": (
                    "Accidents happen under stress. Reporting immediately—even if you already opened a link or typed a "
                    "password—lets administrators help you secure your account quickly. Higher reporting is a sign of an alert campus community."
                ),
            },
        ),
        campus_example={
            "scenario_title": "Helpful vs vague incident report",
            "sender_or_context": "CampusGuard Incident Intake",
            "excerpt": (
                "Helpful report: 'Received SMS at 14:20 claiming exam fee overdue with link https://fee-pay.example.test "
                "and attached PNG screenshot.' Vague report: 'Someone sent something weird.'"
            ),
            "red_flags": [
                "Omitting suspicious URL or timestamp slows correlation across departments.",
                "Forwarding malicious files around group chats spreads exposure.",
            ],
            "safe_response": "Submit the suspicious link/message summary, approximate time, and safe screenshot through /app/report rather than forwarding it.",
        },
        key_takeaways=(
            "Early reporting protects classmates—never hesitate if you already clicked.",
            "Include what happened, approximate time, suspicious URL (without clicking), and clean screenshot.",
            "Report direct threats, blackmail, or intimidation immediately alongside scams.",
        ),
        questions=(
            QuizQuestionSpec(
                id="rep_q1",
                question_type="multiple_choice",
                topic_tag="Effective evidence",
                prompt="Which information makes a campus phishing incident report most helpful for security responders?",
                options=(
                    QuizOptionSpec("a", "Saying 'it looked bad' with zero details"),
                    QuizOptionSpec("b", "Forwarding the live dangerous link to 10 classmates first"),
                    QuizOptionSpec("c", "Exact suspicious URL or sender domain, message text excerpt, timestamp, and clean screenshot"),
                    QuizOptionSpec("d", "Uploading an unrelated document"),
                ),
                correct_option_id="c",
                explanation="Concrete metadata like sender domain, suspicious URL, and timing lets responders link related reports quickly.",
            ),
            QuizQuestionSpec(
                id="rep_q2",
                question_type="true_false",
                topic_tag="No-blame reporting",
                prompt="True or false: If you realize you accidentally entered your password on a phishing site, you should still report it immediately so IT Security can help protect your account.",
                options=(
                    QuizOptionSpec("true", "True — rapid reporting helps secure the account and stop spread"),
                    QuizOptionSpec("false", "False — reporting after clicking causes automatic penalties so stay silent"),
                ),
                correct_option_id="true",
                explanation="Fast reporting allows prompt password/session resets and warning classmates who received the same lure.",
            ),
            QuizQuestionSpec(
                id="rep_q3",
                question_type="scenario",
                topic_tag="Threat and extortion reporting",
                prompt="A student receives threatening harassment messages demanding money or threatening physical harm on campus. Should this be reported in CampusGuard?",
                options=(
                    QuizOptionSpec("a", "No, cybersecurity systems only inspect clickable URLs"),
                    QuizOptionSpec("b", "Yes — threats, blackmail, and harassment can be scanned/reported for urgent campus review"),
                    QuizOptionSpec("c", "Pay the extortion request quietly first"),
                    QuizOptionSpec("d", "Delete everything right away without keeping evidence"),
                ),
                correct_option_id="b",
                explanation="CampusGuard explicitly detects threatening/extortion text alongside scams so campus safety teams can review urgently.",
            ),
            QuizQuestionSpec(
                id="rep_q4",
                question_type="multiple_choice",
                topic_tag="Group chat caution",
                prompt="When you spot a suspicious link circulating in a departmental WhatsApp group, what should you avoid doing?",
                options=(
                    QuizOptionSpec("a", "Submitting a report in CampusGuard"),
                    QuizOptionSpec("b", "Replying with a brief warning not to click without forwarding the clickable link further"),
                    QuizOptionSpec("c", "Clicking the link multiple times from different devices to 'check if it works'"),
                    QuizOptionSpec("d", "Taking a cropped screenshot of the scam message"),
                ),
                correct_option_id="c",
                explanation="Repeatedly visiting suspicious links puts additional devices at risk; capture evidence safely or paste into the CampusGuard scanner.",
            ),
            QuizQuestionSpec(
                id="rep_q5",
                question_type="true_false",
                topic_tag="Reporting culture",
                prompt="True or false: High numbers of reported suspicious emails from a department necessarily mean students there are careless.",
                options=(
                    QuizOptionSpec("true", "True — more reports always prove careless behavior"),
                    QuizOptionSpec("false", "False — higher reporting often indicates attentive, proactive awareness"),
                ),
                correct_option_id="false",
                explanation="Strong reporting volume frequently reflects high student vigilance and trust in institutional security processes.",
            ),
            QuizQuestionSpec(
                id="rep_q6",
                question_type="scenario",
                topic_tag="Track report progress",
                prompt="After submitting an incident in CampusGuard, how can you follow status updates or respond to administrator questions?",
                options=(
                    QuizOptionSpec("a", "You cannot track status after submitting"),
                    QuizOptionSpec("b", "Open My Reports or your Notifications inbox to see status updates and reply via reporter-visible notes"),
                    QuizOptionSpec("c", "Submit five identical duplicate reports every hour"),
                    QuizOptionSpec("d", "Wait for an admin password in email"),
                ),
                correct_option_id="b",
                explanation="My Reports tracks transparent workflow status and reporter-visible notes cleanly without duplicate tickets.",
            ),
        ),
    ),
)

MODULE_BY_SLUG: dict[str, AwarenessModuleSpec] = {
    mod.slug: mod for mod in AWARENESS_MODULES
}
