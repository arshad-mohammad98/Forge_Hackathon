import type {
  CampusFacilityDefinition,
  FacilityHealthState,
} from "@/lib/digital-twin/types";

interface BuildingArtworkProps {
  def: CampusFacilityDefinition;
  healthState: FacilityHealthState;
  isSelected: boolean;
  isPlaying: boolean;
  prefersReduced: boolean;
}

/**
 * Hand-crafted isometric architectural SVG illustrations for all 9 CampusGuard facilities.
 * Buildings maintain sophisticated white/stone/slate/blue-glass architectural materiality across
 * every state; health states appear via restrained status rings and indicator beacons.
 */
export function CampusBuildingArtwork({
  def,
  isSelected,
  isPlaying,
  prefersReduced,
}: BuildingArtworkProps) {
  const strokeAccent = isSelected ? "var(--primary)" : "var(--twin-roof-trim)";
  const outlineWidth = isSelected ? 1.8 : 1.05;

  switch (def.footprintType) {
    case "tower":
      // Administration Building: institutional frontage pillars, entrance canopy, clock cupola & terrace stairs
      return (
        <g>
          {/* Ambient ground shadow */}
          <polygon points="-58,12 10,-22 68,8 0,40" fill="var(--twin-shadow)" />
          {/* Landscaped terrace steps */}
          <polygon
            points="-56,8 0,-20 56,8 0,36"
            fill="var(--twin-walkway)"
            stroke="var(--twin-roof-trim)"
            strokeWidth={0.9}
          />
          <polygon
            points="-18,22 0,31 18,22 0,13"
            fill="var(--twin-road-shade)"
          />
          {/* Left & Right Wings */}
          <polygon
            points="-50,-6 0,18 0,-2 -50,-26"
            fill="var(--twin-wall-lit)"
            stroke={strokeAccent}
            strokeWidth={outlineWidth}
          />
          <polygon
            points="50,-6 0,18 0,-2 50,-26"
            fill="var(--twin-wall-shade)"
            stroke={strokeAccent}
            strokeWidth={outlineWidth}
          />
          {/* Main pitched roof deck */}
          <polygon
            points="0,-48 52,-24 0,0 -52,-24"
            fill="var(--twin-roof)"
            stroke={strokeAccent}
            strokeWidth={outlineWidth}
          />
          {/* Wing recessed window rows */}
          <line x1="-42" y1="-15" x2="-18" y2="-4" stroke="var(--twin-glass-deep)" strokeWidth={2.4} strokeDasharray="4 3" />
          <line x1="18" y1="-4" x2="42" y2="-15" stroke="var(--twin-glass-deep)" strokeWidth={2.4} strokeDasharray="4 3" />
          {/* Front entrance canopy & 4 institutional pillars */}
          <polygon
            points="-18,8 0,17 18,8 0,-1"
            fill="var(--twin-wall-lit)"
            stroke="var(--twin-roof-trim)"
            strokeWidth={1}
          />
          <line x1="-13" y1="9" x2="-13" y2="21" stroke="var(--twin-wall-shade)" strokeWidth={2.4} />
          <line x1="-5" y1="13" x2="-5" y2="25" stroke="var(--twin-wall-shade)" strokeWidth={2.4} />
          <line x1="5" y1="13" x2="5" y2="25" stroke="var(--twin-wall-mid)" strokeWidth={2.4} />
          <line x1="13" y1="9" x2="13" y2="21" stroke="var(--twin-wall-mid)" strokeWidth={2.4} />
          {/* Central Clock Cupola Turret */}
          <polygon points="-16,-24 0,-16 0,-38 -16,-46" fill="var(--twin-wall-lit)" stroke={strokeAccent} strokeWidth={0.95} />
          <polygon points="16,-24 0,-16 0,-38 16,-46" fill="var(--twin-wall-shade)" stroke={strokeAccent} strokeWidth={0.95} />
          <polygon points="0,-58 18,-48 0,-38 -18,-48" fill="var(--twin-glass-deep)" stroke={strokeAccent} strokeWidth={0.95} />
          <line x1="0" y1="-58" x2="0" y2="-70" stroke="var(--twin-roof-trim)" strokeWidth={1.3} />
          <circle cx="-8" cy="-31" r="3.2" fill="var(--surface)" stroke="var(--twin-glass-deep)" strokeWidth={1} />
          <circle cx="8" cy="-31" r="3.2" fill="var(--surface)" stroke="var(--twin-glass-deep)" strokeWidth={1} />
        </g>
      );

    case "hall":
      // Academic Block: Multi-storey dual-wing complex with three window tiers, stairs & rooftop clerestory
      return (
        <g>
          <polygon points="-66,14 8,-24 72,10 0,44" fill="var(--twin-shadow)" />
          {/* Entry Courtyard Steps */}
          <polygon points="-62,6 0,36 62,6 0,-24" fill="var(--twin-walkway)" stroke="var(--twin-roof-trim)" strokeWidth={0.85} />
          {/* Multi-storey West-facing lit facade */}
          <polygon
            points="-58,4 0,32 0,-8 -58,-36"
            fill="var(--twin-wall-lit)"
            stroke={strokeAccent}
            strokeWidth={outlineWidth}
          />
          {/* Multi-storey East-facing shaded facade */}
          <polygon
            points="58,4 0,32 0,-8 58,-36"
            fill="var(--twin-wall-shade)"
            stroke={strokeAccent}
            strokeWidth={outlineWidth}
          />
          {/* Main roof slab + parapet */}
          <polygon
            points="0,-64 58,-36 0,-8 -58,-36"
            fill="var(--twin-roof)"
            stroke={strokeAccent}
            strokeWidth={outlineWidth}
          />
          <polygon
            points="0,-59 48,-36 0,-13 -48,-36"
            fill="var(--twin-roof-shade)"
          />
          {/* 3 Storeys of recessed muted blue glass window bays */}
          {[-2, -13, -24].map((dy) => (
            <g key={dy}>
              <line
                x1="-50"
                y1={dy - 2}
                x2="-10"
                y2={dy + 18}
                stroke="var(--twin-glass)"
                strokeWidth={3.2}
                strokeDasharray="6 3"
              />
              <line
                x1="10"
                y1={dy + 18}
                x2="50"
                y2={dy - 2}
                stroke="var(--twin-glass-deep)"
                strokeWidth={3.2}
                strokeDasharray="6 3"
              />
            </g>
          ))}
          {/* Prominent central glazed atrium entrance + stairs */}
          <polygon points="-10,12 0,17 10,12 10,30 0,35 -10,30" fill="var(--twin-glass)" stroke="var(--twin-glass-deep)" strokeWidth={0.9} />
          <polygon points="-12,30 0,36 12,30 0,24" fill="var(--twin-roof-shade)" />
          {/* Rooftop skylight ridge */}
          <polygon points="-24,-40 0,-52 24,-40 0,-28" fill="var(--twin-glass)" stroke="var(--twin-glass-deep)" strokeWidth={0.9} />
        </g>
      );

    case "library":
      // Central Library: Modern stepped plinth, expansive double-height glass reading room & cantilevered skylight
      return (
        <g>
          <polygon points="-58,12 6,-22 64,8 0,40" fill="var(--twin-shadow)" />
          {/* Stepped stone terrace */}
          <polygon points="-54,8 0,34 54,8 0,-18" fill="var(--twin-walkway)" stroke="var(--twin-roof-trim)" strokeWidth={0.9} />
          {/* Double-height glass curtain walls */}
          <polygon
            points="-46,2 0,24 0,-8 -46,-30"
            fill="var(--twin-glass)"
            stroke="var(--twin-glass-deep)"
            strokeWidth={outlineWidth}
          />
          <polygon
            points="46,2 0,24 0,-8 46,-30"
            fill="var(--twin-glass-deep)"
            stroke="var(--twin-glass-deep)"
            strokeWidth={outlineWidth}
          />
          {/* Subtle white interior floor plate seen through glass */}
          <line x1="-44" y1="-12" x2="0" y2="10" stroke="var(--surface)" strokeWidth={1.8} strokeOpacity={0.75} />
          <line x1="0" y1="10" x2="44" y2="-12" stroke="var(--surface)" strokeWidth={1.8} strokeOpacity={0.55} />
          {/* Vertical architectural mullions */}
          {[-34, -22, -10].map((mx) => (
            <line key={mx} x1={mx} y1={mx * 0.45 - 9} x2={mx} y2={mx * 0.45 + 21} stroke="var(--surface)" strokeWidth={1} strokeOpacity={0.8} />
          ))}
          {[10, 22, 34].map((mx) => (
            <line key={mx} x1={mx} y1={-mx * 0.45 - 9} x2={mx} y2={-mx * 0.45 + 21} stroke="var(--surface)" strokeWidth={1} strokeOpacity={0.65} />
          ))}
          {/* Cantilevered crisp overhang roof */}
          <polygon
            points="0,-54 52,-29 0,-4 -52,-29"
            fill="var(--twin-wall-lit)"
            stroke={strokeAccent}
            strokeWidth={outlineWidth}
          />
          {/* Circular reading skylight dome */}
          <ellipse cx="0" cy="-31" rx="18" ry="9" fill="var(--twin-glass)" stroke="var(--twin-glass-deep)" strokeWidth={1} />
          <ellipse cx="-3" cy="-33" rx="7" ry="3.5" fill="var(--surface)" fillOpacity={0.5} />
        </g>
      );

    case "lab":
      // Computer Laboratory: Contemporary technical building with deep-blue louver fins & sawtooth daylight roof
      return (
        <g>
          <polygon points="-58,10 6,-22 62,6 0,38" fill="var(--twin-shadow)" />
          <polygon points="-52,6 0,30 52,6 0,-18" fill="var(--twin-walkway)" stroke="var(--twin-roof-trim)" strokeWidth={0.8} />
          {/* Main technical block */}
          <polygon
            points="-46,2 0,24 0,-6 -46,-28"
            fill="var(--twin-wall-lit)"
            stroke={strokeAccent}
            strokeWidth={outlineWidth}
          />
          <polygon
            points="46,2 0,24 0,-6 46,-28"
            fill="var(--twin-wall-shade)"
            stroke={strokeAccent}
            strokeWidth={outlineWidth}
          />
          {/* Continuous deep-blue glass band with vertical architectural sun-fins */}
          <polygon points="-43,-12 -4,7 -4,-1 -43,-20" fill="var(--twin-glass-deep)" />
          <polygon points="4,7 43,-12 43,-20 4,-1" fill="var(--twin-glass)" />
          {[-34, -24, -14].map((x) => (
            <line key={x} x1={x} y1={-4 + x * 0.45} x2={x} y2={7 + x * 0.45} stroke="var(--primary-dark)" strokeWidth={1.6} />
          ))}
          {/* Stepped modern roof */}
          <polygon points="0,-50 48,-27 0,-4 -48,-27" fill="var(--twin-roof)" stroke={strokeAccent} strokeWidth={outlineWidth} />
          {/* Dual sawtooth technical skylight bays */}
          <polygon points="-24,-29 -6,-38 14,-28 -4,-19" fill="var(--twin-glass)" stroke="var(--twin-glass-deep)" strokeWidth={0.9} />
          <polygon points="-4,-39 14,-48 34,-38 16,-29" fill="var(--twin-glass)" stroke="var(--twin-glass-deep)" strokeWidth={0.9} />
        </g>
      );

    case "hostel":
      // Student Hostel: Multi-storey 4-tier L-wing residential block with inset balconies & repeated windows
      return (
        <g>
          <polygon points="-62,14 6,-22 66,8 0,42" fill="var(--twin-shadow)" />
          <polygon points="-56,8 0,34 56,8 0,-18" fill="var(--twin-walkway)" stroke="var(--twin-roof-trim)" strokeWidth={0.8} />
          {/* Tall 4-tier residential walls */}
          <polygon
            points="-50,4 0,28 0,-14 -50,-38"
            fill="var(--twin-wall-lit)"
            stroke={strokeAccent}
            strokeWidth={outlineWidth}
          />
          <polygon
            points="50,4 0,28 0,-14 50,-38"
            fill="var(--twin-wall-shade)"
            stroke={strokeAccent}
            strokeWidth={outlineWidth}
          />
          {/* Flat parapet roof with solar/water heater accent panel */}
          <polygon
            points="0,-60 50,-36 0,-12 -50,-36"
            fill="var(--twin-roof)"
            stroke={strokeAccent}
            strokeWidth={outlineWidth}
          />
          <polygon points="-16,-40 0,-48 20,-38 4,-30" fill="var(--twin-glass)" stroke="var(--twin-glass-deep)" strokeWidth={0.8} />
          {/* 3 upper balcony/window rows */}
          {[-4, -14, -24].map((dy) => (
            <g key={dy}>
              <line x1="-43" y1={dy - 2} x2="-7" y2={dy + 15} stroke="var(--twin-glass)" strokeWidth={2.5} strokeDasharray="5 3" />
              <line x1="7" y1={dy + 15} x2="43" y2={dy - 2} stroke="var(--twin-glass-deep)" strokeWidth={2.5} strokeDasharray="5 3" />
              {/* Subtle balcony rail highlight */}
              <line x1="-43" y1={dy} x2="-7" y2={dy + 17} stroke="var(--twin-roof-trim)" strokeWidth={0.9} />
            </g>
          ))}
          {/* Residential entry awning */}
          <polygon points="-10,16 0,21 10,16 0,11" fill="var(--twin-glass-deep)" />
        </g>
      );

    case "exam":
      // Examination Centre: Wide grand hall with prominent front gabled entrance portico & broad steps
      return (
        <g>
          <polygon points="-64,12 8,-22 68,10 0,42" fill="var(--twin-shadow)" />
          {/* Broad front steps plaza */}
          <polygon points="-58,8 0,36 58,8 0,-20" fill="var(--twin-walkway)" stroke="var(--twin-roof-trim)" strokeWidth={0.9} />
          <polygon points="-16,24 0,32 16,24 0,16" fill="var(--twin-road-shade)" />
          {/* Wide symmetrical main hall */}
          <polygon points="-52,2 0,26 0,-6 -52,-30" fill="var(--twin-wall-lit)" stroke={strokeAccent} strokeWidth={outlineWidth} />
          <polygon points="52,2 0,26 0,-6 52,-30" fill="var(--twin-wall-shade)" stroke={strokeAccent} strokeWidth={outlineWidth} />
          <polygon points="0,-54 54,-29 0,-4 -54,-29" fill="var(--twin-roof)" stroke={strokeAccent} strokeWidth={outlineWidth} />
          {/* High vertical arched examination hall windows */}
          <line x1="-44" y1="-10" x2="-16" y2="4" stroke="var(--twin-glass)" strokeWidth={4} strokeDasharray="4 4" />
          <line x1="16" y1="4" x2="44" y2="-10" stroke="var(--twin-glass-deep)" strokeWidth={4} strokeDasharray="4 4" />
          {/* Prominent jutting entrance portico pavilion */}
          <polygon points="-16,12 0,20 16,12 0,4" fill="var(--twin-wall-lit)" stroke={strokeAccent} strokeWidth={1} />
          <polygon points="-16,12 0,20 0,30 -16,22" fill="var(--twin-glass-deep)" />
          <polygon points="16,12 0,20 0,30 16,22" fill="var(--twin-glass)" />
          <polygon points="0,-8 18,2 0,11 -18,2" fill="var(--twin-glass-deep)" stroke={strokeAccent} strokeWidth={0.9} />
        </g>
      );

    case "research":
      // Research Building: Glass-and-stone laboratory facility with glazed stairwell spine & rooftop dome + equipment bays
      return (
        <g>
          <polygon points="-58,12 6,-22 62,6 0,38" fill="var(--twin-shadow)" />
          <polygon points="-52,6 0,30 52,6 0,-18" fill="var(--twin-walkway)" stroke="var(--twin-roof-trim)" strokeWidth={0.85} />
          {/* Lab wings */}
          <polygon points="-46,2 0,24 0,-8 -46,-30" fill="var(--twin-wall-lit)" stroke={strokeAccent} strokeWidth={outlineWidth} />
          <polygon points="46,2 0,24 0,-8 46,-30" fill="var(--twin-wall-shade)" stroke={strokeAccent} strokeWidth={outlineWidth} />
          {/* Vertical glass spine at front corner */}
          <polygon points="-8,20 0,24 0,-10 -8,-14" fill="var(--twin-glass)" />
          <polygon points="8,20 0,24 0,-10 8,-14" fill="var(--twin-glass-deep)" />
          {/* Facade laboratory ribbon glass */}
          <line x1="-42" y1="-12" x2="-10" y2="3" stroke="var(--twin-glass)" strokeWidth={3} />
          <line x1="10" y1="3" x2="42" y2="-12" stroke="var(--twin-glass-deep)" strokeWidth={3} />
          {/* Roof + rooftop equipment enclosures & research observatory dome */}
          <polygon points="0,-54 48,-31 0,-8 -48,-31" fill="var(--twin-roof)" stroke={strokeAccent} strokeWidth={outlineWidth} />
          <polygon points="6,-24 22,-32 32,-27 16,-19" fill="var(--twin-wall-shade)" stroke="var(--twin-roof-trim)" strokeWidth={0.9} />
          <path d="M -20,-33 A 14,12 0 0,1 8,-33 Z" fill="var(--twin-wall-lit)" stroke="var(--twin-glass-deep)" strokeWidth={1.1} />
          <ellipse cx="-6" cy="-33" rx="14" ry="5.5" fill="var(--twin-roof-shade)" stroke="var(--twin-roof-trim)" strokeWidth={0.8} />
        </g>
      );

    case "hub":
      // IT Services Centre: Compact technical facility with service doors, ventilated grilles & telemetry dish
      return (
        <g>
          <polygon points="-50,10 6,-20 56,6 0,34" fill="var(--twin-shadow)" />
          <polygon points="-46,6 0,28 46,6 0,-16" fill="var(--twin-walkway)" stroke="var(--twin-roof-trim)" strokeWidth={0.85} />
          <polygon points="-40,2 0,22 0,-6 -40,-26" fill="var(--twin-wall-lit)" stroke={strokeAccent} strokeWidth={outlineWidth} />
          <polygon points="40,2 0,22 0,-6 40,-26" fill="var(--twin-wall-shade)" stroke={strokeAccent} strokeWidth={outlineWidth} />
          <polygon points="0,-46 42,-26 0,-6 -42,-26" fill="var(--twin-roof-shade)" stroke={strokeAccent} strokeWidth={outlineWidth} />
          {/* Louver grilles & secure service bay */}
          <line x1="-32" y1="-10" x2="-12" y2="0" stroke="var(--twin-glass-deep)" strokeWidth={2.5} strokeDasharray="3 2" />
          <polygon points="10,13 24,6 24,18 10,25" fill="var(--twin-glass-deep)" />
          {/* Rooftop parabolic dish & status array unit */}
          <polygon points="-16,-25 -2,-32 10,-26 -4,-19" fill="var(--surface)" stroke="var(--twin-roof-trim)" strokeWidth={0.8} />
          <line x1="16" y1="-26" x2="16" y2="-38" stroke="var(--twin-glass-deep)" strokeWidth={1.6} />
          <path d="M 9,-41 Q 16,-35 23,-41" fill="none" stroke="var(--twin-glass-deep)" strokeWidth={2} />
        </g>
      );

    case "relay":
    default:
      // Campus Wi-Fi Services: Equipment hut + tapered truss tower with subtle coverage arcs
      return (
        <g>
          <polygon points="-42,8 4,-16 46,6 0,28" fill="var(--twin-shadow)" />
          <polygon points="-38,6 0,24 38,6 0,-12" fill="var(--twin-road)" stroke="var(--twin-roof-trim)" strokeWidth={0.9} />
          {/* Equipment shelter */}
          <polygon points="-24,2 -8,10 -8,-4 -24,-12" fill="var(--twin-wall-lit)" stroke={strokeAccent} strokeWidth={0.9} />
          <polygon points="-8,10 6,3 6,-11 -8,-4" fill="var(--twin-wall-shade)" stroke={strokeAccent} strokeWidth={0.9} />
          <polygon points="-24,-12 -8,-19 6,-11 -8,-4" fill="var(--twin-roof-shade)" stroke={strokeAccent} strokeWidth={0.9} />
          {/* Tapered lattice communications mast */}
          <polygon points="8,8 22,8 17,-44 13,-44" fill="none" stroke="var(--twin-glass-deep)" strokeWidth={1.4} />
          <line x1="10" y1="-8" x2="20" y2="-16" stroke="var(--twin-glass-deep)" strokeWidth={1.1} />
          <line x1="20" y1="-8" x2="10" y2="-16" stroke="var(--twin-glass-deep)" strokeWidth={1.1} />
          <line x1="12" y1="-26" x2="18" y2="-32" stroke="var(--twin-glass-deep)" strokeWidth={1.1} />
          <line x1="18" y1="-26" x2="12" y2="-32" stroke="var(--twin-glass-deep)" strokeWidth={1.1} />
          <line x1="15" y1="-44" x2="15" y2="-56" stroke="var(--primary-dark)" strokeWidth={2} />
          <circle cx="15" cy="-58" r="3.5" fill="var(--primary)" />
          {/* Subtle animated Wi-Fi coverage arcs (halted smoothly when paused or reduced motion) */}
          <g className={isPlaying && !prefersReduced ? "twin-status-pulse" : undefined}>
            <path d="M 3,-52 Q 15,-64 27,-52" fill="none" stroke="var(--primary)" strokeWidth={1.5} strokeOpacity={0.75} />
            <path d="M -4,-45 Q 15,-61 34,-45" fill="none" stroke="var(--primary)" strokeWidth={1.3} strokeOpacity={0.5} />
          </g>
        </g>
      );
  }
}

export function getHealthRingStyle(healthState: FacilityHealthState): {
  stroke: string;
  dotFill: string;
  pulse: boolean;
  dashed: boolean;
} {
  switch (healthState) {
    case "disrupted":
      return {
        stroke: "var(--danger)",
        dotFill: "var(--danger)",
        pulse: true,
        dashed: false,
      };
    case "attention_required":
      return {
        stroke: "var(--amber)",
        dotFill: "var(--amber-dark)",
        pulse: true,
        dashed: true,
      };
    case "recovering":
      return {
        stroke: "var(--primary)",
        dotFill: "var(--primary)",
        pulse: false,
        dashed: true,
      };
    case "restored":
      return {
        stroke: "var(--teal)",
        dotFill: "var(--teal)",
        pulse: false,
        dashed: false,
      };
    case "healthy":
    default:
      return {
        stroke: "var(--success)",
        dotFill: "var(--success)",
        pulse: false,
        dashed: false,
      };
  }
}
