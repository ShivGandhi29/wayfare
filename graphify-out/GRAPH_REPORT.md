# Graph Report - wayfare  (2026-12-13)

## Corpus Check
- 75 files · ~73,442 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 7 file(s) not represented in the graph (top: (none) 4, .example 1, .patch 1)

## Summary
- 488 nodes · 1019 edges · 56 communities (23 shown, 33 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 21 edges (avg confidence: 0.85)
- Token cost: 0 input · 493,106 output

## Community Hubs (Navigation)
- Trip Overview Screen
- Design Tokens Gallery
- Root Layout & Local Cache Clear
- App Icon Config
- Phase 2 Offline Verification
- Canonical Schema (SQL Design Doc)
- Lint & Format Tooling
- Expo SDK Dependencies
- Sign-In & OTP Auth
- Applied Postgres Init Migration
- Core Package Manifest
- Reset-Project Script
- AI Provider Adapters Design
- Design Tokens & AI Capabilities Doc
- NPM Scripts & Platforms
- Agent & Expo Setup Docs
- Supabase Data-Minimization Plan
- TypeScript Config
- Prototype UI Rendering Functions
- Local Dev Setup Guide
- Metro Bundler Config
- Android Icon Foreground Layer
- Android Icon Monochrome Layer
- Wayfare App Icon Artwork
- Days Unique-Date Migration
- Web Favicon Mark
- Splash Icon & App Identity
- Expo Dev Client Dependency
- Expo Glass Effect Dependency
- Barlow Condensed Font Dependency
- Inter Font Dependency
- Expo Network Dependency
- Expo Router Dependency
- Expo Splash Screen Dependency
- Expo Status Bar Dependency
- Fractional Indexing Dependency
- React DOM Dependency
- Gesture Handler Dependency
- Random Values Polyfill Dependency
- Reanimated Dependency
- URL Polyfill Dependency
- React Native Web Dependency
- React Native Worklets Dependency
- Supabase JS Client Dependency
- Prototype Day Card Rendering
- Prototype Review Queue Rendering
- Expo Symbol Icon Asset
- Blank Icon Grid Asset
- Android Icon Background Layer
- Prototype AI Settings Screen

## God Nodes (most connected - your core abstractions)
1. `getDb()` - 34 edges
2. `TripOverview()` - 25 edges
3. `PLAN.md: Wayfare Build Plan` - 25 edges
4. `useAppTheme()` - 21 edges
5. `Text()` - 20 edges
6. `notifyLocalChange()` - 18 edges
7. `The AI Layer Design Doc` - 15 edges
8. `react-native` - 14 edges
9. `expo` - 13 edges
10. `profiles` - 13 edges

## Surprising Connections (you probably didn't know these)
- `Ask Wayfare Feature` --semantically_similar_to--> `Six AI Capabilities (auditTrip, draftDay, parseBooking, enrichPlace, draftChecklist, askTrip)`  [INFERRED] [semantically similar]
  prototype/index.html → docs/ai-layer.md
- `suggestDestinations AI Capability` --semantically_similar_to--> `Ask Wayfare Feature`  [INFERRED] [semantically similar]
  docs/feature-trip-kickoff-suggestions.md → prototype/index.html
- `PLAN.md: Wayfare Build Plan` --references--> `Magic Link Email Template`  [EXTRACTED]
  PLAN.md → supabase/templates/magic_link.html
- `Dev Setup Guide` --references--> `PLAN.md: Wayfare Build Plan`  [EXTRACTED]
  docs/dev-setup.md → PLAN.md
- `Trip Kickoff Suggestions Feature Plan` --references--> `PLAN.md: Wayfare Build Plan`  [EXTRACTED]
  docs/feature-trip-kickoff-suggestions.md → PLAN.md

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **AI Provider Adapters Implementing AiProvider** — docs_ai_layer_aiprovider_interface, docs_ai_layer_claude_provider, docs_ai_layer_openai_provider, docs_ai_layer_gemini_provider, docs_ai_layer_null_provider [INFERRED 0.90]
- **Offline Sync Mechanism (pull/realtime/queue/indicator)** — plan_mutation_queue, plan_offline_first, plan_fractional_indexing, docs_phase_2_verification_sync_indicator_states [INFERRED 0.85]
- **AI Trust and Transparency Pattern** — plan_byok, plan_ai_review_queue, docs_supabase_plan_no_ai_data_rule, docs_supabase_plan_local_usage_log [INFERRED 0.80]

## Communities (56 total, 33 thin omitted)

### Community 0 - "Trip Overview Screen"
Cohesion: 0.07
Nodes (62): expo-sqlite@~58.0.19, expo-sqlite, uuid, styles, TripOverview(), addDestination(), changeEndDate(), changeStartDate() (+54 more)

### Community 1 - "Design Tokens Gallery"
Cohesion: 0.09
Nodes (45): react-native@0.88.2, react-native, Section(), styles, Swatch, SwatchRow(), TokensGallery(), styles (+37 more)

### Community 2 - "Root Layout & Local Cache Clear"
Cohesion: 0.10
Nodes (29): react, @react-native-async-storage/async-storage, RootLayout(), RootNavigator(), clearLocalData(), TRIP_SCOPED_TABLES, getPendingMutationCount(), onLocalChange() (+21 more)

### Community 3 - "App Icon Config"
Cohesion: 0.07
Nodes (27): backgroundColor, backgroundImage, foregroundImage, monochromeImage, adaptiveIcon, package, predictiveBackGestureEnabled, reactCompiler (+19 more)

### Community 4 - "Phase 2 Offline Verification"
Cohesion: 0.13
Nodes (12): Airplane-Mode Offline Verification Test, Phase 2 Verification Checklist, Sync Indicator States (Offline/Syncing/Synced), Wayfare Data Model, Fractional Indexing for Sort Columns, Mutation Queue (table-agnostic offline write queue), Phase Roadmap (0-8), PLAN.md: Wayfare Build Plan (+4 more)

### Community 5 - "Canonical Schema (SQL Design Doc)"
Cohesion: 0.30
Nodes (16): app.can_edit(), app.is_member(), app.seed_owner_membership(), bookings, checklist_items, day_items, days, destinations (+8 more)

### Community 6 - "Lint & Format Tooling"
Cohesion: 0.12
Nodes (17): { defineConfig }, expoConfig, devDependencies, eslint@^9.39.5, eslint-config-expo@^58.0.4, patch-package@^8.0.1, prettier@^3.10.2, @types/react@~19.3.0 (+9 more)

### Community 7 - "Expo SDK Dependencies"
Cohesion: 0.11
Nodes (18): dependencies, expo-constants@~58.0.16, expo-device@~58.0.5, expo-font@~58.0.12, @expo-google-fonts/noto-sans-sc@^0.4.4, expo-image@~58.0.19, expo-system-ui@~58.0.7, @expo/ui@~58.1.2 (+10 more)

### Community 8 - "Sign-In & OTP Auth"
Cohesion: 0.20
Nodes (12): SignIn(), devSignIn(), Stage, styles, DEV_TEST_ACCOUNTS, devQuickSignIn(), fetchLatestCode(), isLocalDevStack() (+4 more)

### Community 9 - "Applied Postgres Init Migration"
Cohesion: 0.33
Nodes (16): app.can_edit(), app.is_member(), app.seed_owner_membership(), bookings, checklist_items, day_items, days, destinations (+8 more)

### Community 10 - "Core Package Manifest"
Cohesion: 0.13
Nodes (14): expo-linking@~58.0.17, expo-symbols@~58.0.5, expo-web-browser@~58.1.0, react-native-safe-area-context@~5.11.1, react-native-screens@~4.31.0, main, name, private (+6 more)

### Community 11 - "Reset-Project Script"
Cohesion: 0.15
Nodes (8): exampleAssets, exampleDirPath, fs, oldDirs, path, readline, rl, root

### Community 12 - "AI Provider Adapters Design"
Cohesion: 0.27
Nodes (8): The AI Layer Design Doc, AiProvider TypeScript Interface, ClaudeProvider Adapter, GeminiProvider Adapter, NullProvider, OpenAiProvider Adapter, Trip Serializer (src/ai/context.ts), AiProvider Interface (PLAN.md)

### Community 13 - "Design Tokens & AI Capabilities Doc"
Cohesion: 0.29
Nodes (9): Six AI Capabilities (auditTrip, draftDay, parseBooking, enrichPlace, draftChecklist, askTrip), Design Tokens Doc, Semantic Colors (suggest teal / booknow yellow), Typography Scale (Barlow Condensed / Inter / Noto Sans SC), Trip Kickoff Suggestions Feature Plan, Reusing ideas Table for AI Destination Suggestions, suggestDestinations AI Capability, Ask Wayfare Feature (+1 more)

### Community 14 - "NPM Scripts & Platforms"
Cohesion: 0.18
Nodes (11): scripts, android, format, format:check, ios, lint, postinstall, reset-project (+3 more)

### Community 15 - "Agent & Expo Setup Docs"
Cohesion: 0.29
Nodes (6): AGENTS.md Agent Instructions, Continuous Native Generation (CNG), EAS Build / Submit / Update, Expo Go Native Module Limitation, Expo Router, README.md: Expo App Getting Started

### Community 16 - "Supabase Data-Minimization Plan"
Cohesion: 0.29
Nodes (6): Per-Provider Key Storage (expo-secure-store), Supabase Plan Doc, Supabase Free Tier Headroom Analysis, Local-Only AI Usage Log, Soft-Delete 30-Day Retention Policy, Supabase Storage for Files, Not DB Blobs

### Community 17 - "TypeScript Config"
Cohesion: 0.25
Nodes (7): expo/tsconfig.base, compilerOptions, paths, strict, extends, include, @/assets/*

### Community 18 - "Prototype UI Rendering Functions"
Cohesion: 0.29
Nodes (7): answerAskPrompt() function, buildAppInner() function, countdown() function, render() function, renderSidebar() function, wire() function, wireAsk() function

### Community 19 - "Local Dev Setup Guide"
Cohesion: 0.33
Nodes (4): Dev Setup Guide, Local Supabase Stack (Docker), resolveLocalUrl() Real-Device LAN IP Resolution, Magic Link Email Template

### Community 20 - "Metro Bundler Config"
Cohesion: 0.33
Nodes (4): config, { getDefaultConfig }, expo@~58.1.3, expo

### Community 21 - "Android Icon Foreground Layer"
Cohesion: 0.67
Nodes (3): Android Adaptive Icon (foreground/background layer system), Android Icon Foreground (Wayfare chevron mark), Wayfare Chevron/Arrow Brand Mark

### Community 23 - "Wayfare App Icon Artwork"
Cohesion: 1.00
Nodes (3): Wayfare App Icon, Map Grid Background Motif, Mountain/Arrow Glyph Mark

## Knowledge Gaps
- **31 isolated node(s):** `expo/tsconfig.base`, `Expo Go Native Module Limitation`, `Fractional Indexing for Sort Columns`, `<TripMap> Component (online/offline map renderers)`, `Phase Roadmap (0-8)` (+26 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 153 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **33 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `dependencies` connect `Expo SDK Dependencies` to `Trip Overview Screen`, `Design Tokens Gallery`, `Core Package Manifest`, `Metro Bundler Config`, `Expo Dev Client Dependency`, `Expo Glass Effect Dependency`, `Barlow Condensed Font Dependency`, `Inter Font Dependency`, `Expo Network Dependency`, `Expo Router Dependency`, `Expo Splash Screen Dependency`, `Expo Status Bar Dependency`, `Fractional Indexing Dependency`, `React DOM Dependency`, `Gesture Handler Dependency`, `Random Values Polyfill Dependency`, `Reanimated Dependency`, `URL Polyfill Dependency`, `React Native Web Dependency`, `React Native Worklets Dependency`, `Supabase JS Client Dependency`?**
  _High betweenness centrality (0.040) - this node is a cross-community bridge._
- **What connects `expo/tsconfig.base`, `Expo Go Native Module Limitation`, `Fractional Indexing for Sort Columns` to the rest of the system?**
  _31 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Trip Overview Screen` be split into smaller, more focused modules?**
  _Cohesion score 0.06613924050632912 - nodes in this community are weakly interconnected._
- **Why does `react` connect `Root Layout & Local Cache Clear` to `Trip Overview Screen`, `Design Tokens Gallery`, `Expo SDK Dependencies`, `Sign-In & OTP Auth`, `Core Package Manifest`?**
  _High betweenness centrality (0.036) - this node is a cross-community bridge._
- **Should `Design Tokens Gallery` be split into smaller, more focused modules?**
  _Cohesion score 0.08870056497175141 - nodes in this community are weakly interconnected._
- **Why does `react-native` connect `Design Tokens Gallery` to `Sign-In & OTP Auth`, `Trip Overview Screen`, `Core Package Manifest`, `Root Layout & Local Cache Clear`?**
  _High betweenness centrality (0.035) - this node is a cross-community bridge._
- **Should `Root Layout & Local Cache Clear` be split into smaller, more focused modules?**
  _Cohesion score 0.10121457489878542 - nodes in this community are weakly interconnected._