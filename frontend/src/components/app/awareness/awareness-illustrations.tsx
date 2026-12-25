"use client";

interface ModuleIllustrationProps {
  illustrationKey: string;
  className?: string;
}

/**
 * Original bespoke architectural line/block SVG illustrations for all 8 Awareness modules.
 * Styled strictly with CampusGuard light-blue & teal/amber CSS tokens in globals.css.
 */
export function AwarenessModuleIllustration({
  illustrationKey,
  className,
}: ModuleIllustrationProps) {
  return (
    <svg
      viewBox="0 0 180 96"
      role="img"
      aria-hidden="true"
      className={className}
    >
      {/* Clean sky backdrop card */}
      <rect
        x="2"
        y="2"
        width="176"
        height="92"
        rx="10"
        fill="var(--sky-100)"
        stroke="var(--border)"
        strokeWidth="1.2"
      />
      <circle cx="30" cy="24" r="14" fill="var(--sky-200)" opacity="0.65" />
      <circle cx="152" cy="72" r="18" fill="var(--sky-200)" opacity="0.55" />

      {renderModuleArtwork(illustrationKey)}
    </svg>
  );
}

function renderModuleArtwork(key: string) {
  switch (key) {
    case "phishing":
      return (
        <g>
          {/* Suspicious message card + magnifying inspection ring */}
          <rect
            x="32"
            y="22"
            width="92"
            height="56"
            rx="7"
            fill="var(--surface)"
            stroke="var(--primary)"
            strokeWidth="1.6"
          />
          <polyline
            points="34,26 78,52 122,26"
            fill="none"
            stroke="var(--sky-300)"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <line x1="44" y1="62" x2="86" y2="62" stroke="var(--sky-200)" strokeWidth="4" strokeLinecap="round" />
          {/* Verification badge magnifying glass */}
          <circle
            cx="126"
            cy="56"
            r="16"
            fill="var(--amber-tint)"
            stroke="var(--amber-dark)"
            strokeWidth="2"
          />
          <line
            x1="138"
            y1="68"
            x2="148"
            y2="78"
            stroke="var(--amber-dark)"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <path
            d="M126 49v8m0 4v1"
            stroke="var(--amber-dark)"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </g>
      );

    case "passwords":
      return (
        <g>
          {/* Strong passphrase bar + vault shield */}
          <rect
            x="30"
            y="34"
            width="120"
            height="34"
            rx="8"
            fill="var(--surface)"
            stroke="var(--primary)"
            strokeWidth="1.6"
          />
          {[0, 1, 2, 3].map((i) => (
            <rect
              key={i}
              x={40 + i * 25}
              y="47"
              width="19"
              height="8"
              rx="3"
              fill={i < 3 ? "var(--primary)" : "var(--teal)"}
            />
          ))}
          <path
            d="M90 14l22 7v11c0 11-9 20-22 24-13-4-22-13-22-24V21l22-7z"
            fill="var(--teal-tint)"
            stroke="var(--teal-dark)"
            strokeWidth="1.6"
          />
          <path
            d="M84 32l4 4 8-8"
            fill="none"
            stroke="var(--teal-dark)"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      );

    case "mfa":
      return (
        <g>
          {/* Mobile authenticator token + prompt denial lock */}
          <rect
            x="52"
            y="14"
            width="46"
            height="70"
            rx="8"
            fill="var(--surface)"
            stroke="var(--primary)"
            strokeWidth="1.6"
          />
          <rect x="61" y="24" width="28" height="22" rx="4" fill="var(--primary-tint)" />
          <circle cx="75" cy="35" r="5" fill="var(--primary)" />
          <rect x="62" y="54" width="26" height="5" rx="2.5" fill="var(--teal)" />
          <rect x="62" y="64" width="18" height="5" rx="2.5" fill="var(--sky-300)" />
          {/* Secondary key badge */}
          <circle
            cx="120"
            cy="48"
            r="17"
            fill="var(--teal-tint)"
            stroke="var(--teal-dark)"
            strokeWidth="1.8"
          />
          <path
            d="M113 48l5 5 10-10"
            fill="none"
            stroke="var(--teal-dark)"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      );

    case "qr_safety":
      return (
        <g>
          {/* Framed QR code + URL check inspect */}
          <rect
            x="38"
            y="18"
            width="60"
            height="60"
            rx="8"
            fill="var(--surface)"
            stroke="var(--primary)"
            strokeWidth="1.6"
          />
          <rect x="46" y="26" width="16" height="16" rx="2" fill="none" stroke="var(--primary)" strokeWidth="2.2" />
          <rect x="51" y="31" width="6" height="6" fill="var(--primary)" />
          <rect x="74" y="26" width="16" height="16" rx="2" fill="none" stroke="var(--primary)" strokeWidth="2.2" />
          <rect x="79" y="31" width="6" height="6" fill="var(--primary)" />
          <rect x="46" y="54" width="16" height="16" rx="2" fill="none" stroke="var(--primary)" strokeWidth="2.2" />
          <rect x="51" y="59" width="6" height="6" fill="var(--primary)" />
          <rect x="74" y="54" width="7" height="7" fill="var(--teal)" />
          <rect x="83" y="63" width="7" height="7" fill="var(--primary)" />
          {/* URL Check Banner */}
          <rect
            x="88"
            y="42"
            width="62"
            height="26"
            rx="6"
            fill="var(--amber-tint)"
            stroke="var(--amber-dark)"
            strokeWidth="1.5"
          />
          <line x1="96" y1="52" x2="132" y2="52" stroke="var(--amber-dark)" strokeWidth="2.4" strokeLinecap="round" />
          <line x1="96" y1="60" x2="120" y2="60" stroke="var(--muted-foreground)" strokeWidth="2" strokeLinecap="round" />
        </g>
      );

    case "upi_payments":
      return (
        <g>
          {/* Verification ledger card + unidirectional outgoing guard */}
          <rect
            x="32"
            y="24"
            width="116"
            height="50"
            rx="8"
            fill="var(--surface)"
            stroke="var(--primary)"
            strokeWidth="1.6"
          />
          <rect x="42" y="34" width="38" height="10" rx="3" fill="var(--primary-tint)" />
          <line x1="42" y1="54" x2="96" y2="54" stroke="var(--sky-300)" strokeWidth="3.5" strokeLinecap="round" />
          <line x1="42" y1="62" x2="78" y2="62" stroke="var(--sky-200)" strokeWidth="3.5" strokeLinecap="round" />
          <circle
            cx="124"
            cy="49"
            r="14"
            fill="var(--teal-tint)"
            stroke="var(--teal-dark)"
            strokeWidth="1.8"
          />
          <path
            d="M118 49l4 4 9-9"
            fill="none"
            stroke="var(--teal-dark)"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      );

    case "social_engineering":
      return (
        <g>
          {/* Pretext message vs Independent office verification */}
          <rect
            x="28"
            y="20"
            width="54"
            height="40"
            rx="7"
            fill="var(--surface)"
            stroke="var(--amber-dark)"
            strokeWidth="1.5"
          />
          <line x1="37" y1="34" x2="72" y2="34" stroke="var(--amber)" strokeWidth="3" strokeLinecap="round" />
          <line x1="37" y1="44" x2="62" y2="44" stroke="var(--sky-300)" strokeWidth="3" strokeLinecap="round" />
          <path
            d="M84 44h16"
            stroke="var(--primary)"
            strokeWidth="2"
            strokeDasharray="3 3"
          />
          <rect
            x="100"
            y="34"
            width="54"
            height="42"
            rx="7"
            fill="var(--surface)"
            stroke="var(--primary)"
            strokeWidth="1.6"
          />
          <circle cx="127" cy="50" r="7" fill="var(--teal-tint)" stroke="var(--teal-dark)" strokeWidth="1.6" />
          <path d="M124 50l2.5 2.5 5-5" fill="none" stroke="var(--teal-dark)" strokeWidth="1.8" strokeLinecap="round" />
          <line x1="111" y1="66" x2="143" y2="66" stroke="var(--sky-300)" strokeWidth="3" strokeLinecap="round" />
        </g>
      );

    case "wifi_device_safety":
      return (
        <g>
          {/* Laptop workstation + clean encrypted arc */}
          <rect
            x="48"
            y="30"
            width="84"
            height="42"
            rx="5"
            fill="var(--surface)"
            stroke="var(--primary)"
            strokeWidth="1.6"
          />
          <rect x="38" y="72" width="104" height="7" rx="3" fill="var(--sky-300)" />
          <path
            d="M72 48a24 24 0 0 1 36 0"
            fill="none"
            stroke="var(--teal)"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <path
            d="M80 56a13 13 0 0 1 20 0"
            fill="none"
            stroke="var(--primary)"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <circle cx="90" cy="62" r="3" fill="var(--primary)" />
        </g>
      );

    case "incident_reporting":
    default:
      return (
        <g>
          {/* Clipboard intake report + campus shield protection */}
          <rect
            x="42"
            y="16"
            width="62"
            height="64"
            rx="7"
            fill="var(--surface)"
            stroke="var(--primary)"
            strokeWidth="1.6"
          />
          <rect x="61" y="12" width="24" height="8" rx="3" fill="var(--primary)" />
          <line x1="52" y1="34" x2="94" y2="34" stroke="var(--primary)" strokeWidth="3" strokeLinecap="round" />
          <line x1="52" y1="46" x2="90" y2="46" stroke="var(--sky-300)" strokeWidth="3" strokeLinecap="round" />
          <line x1="52" y1="58" x2="82" y2="58" stroke="var(--sky-200)" strokeWidth="3" strokeLinecap="round" />
          <path
            d="M126 30l18 6v10c0 10-8 17-18 21-10-4-18-11-18-21V36l18-6z"
            fill="var(--primary-tint)"
            stroke="var(--primary)"
            strokeWidth="1.8"
          />
          <path
            d="M121 48l4 4 7-7"
            fill="none"
            stroke="var(--primary)"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      );
  }
}
