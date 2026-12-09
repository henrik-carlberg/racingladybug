# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

Next.js-webbapp som också installeras som PWA (genvägar för kvitto, leverantörsfaktura och att göra, delning av bilder och PDF:er till appen). Mobil webb är fortfarande `web`.

## Users

Ägaren och redovisningskonsulten är lika viktiga, och samarbetet mellan dem är kärnan i produkten:

- **Ägaren** i ett litet svenskt bolag (aktiebolag, enskild firma, handelsbolag, förening). Ofta inte ekonom. Fotar kvitton, attesterar leverantörsfakturor, skickar fakturor, kör lön och vill veta hur det går – oftast från mobilen, mellan annat arbete.
- **Redovisningskonsulten** som ägaren bjuder in, eller en byrå med många klientbolag. Sköter den löpande bokföringen, bankavstämning, moms, lön, periodlås och bokslut – i första hand vid datorn.

Övriga roller som produkten stöder: **anställda** (självservice: tidrapport, utlägg, frånvaro, lönespecifikationer på Min sida) och **revisor** (läsbehörighet till hela bokföringen).

## Product Purpose

Ordna samlar bokföring, fakturering, leverantörsbetalningar, lön och resten av verksamhetens ekonomi i en app för ett eller flera bolag, så att ägaren och konsulten arbetar i samma underlag i stället för att skicka papper, mejl och filer mellan sig. Lyckat är när ägaren lägger minuter i veckan, konsulten kan stänga månaden utan att jaga underlag, och bokföringen håller mot bokföringslagen, Skatteverket och revisorn.

## Positioning

- **Allt på ett ställe.** Bokföring, lön, kund- och leverantörsfakturor, bank och ett hundratal funktioner för ägarfrågor, personal och rapportering i samma app, utan tilläggsprogram.
- **Branschanpassning.** Ett hundratal branschmoduler med färdig bokföringslogik, momshantering och att göra-punkter för just den branschen (från taxi och tandvård till padelhall och cykelverkstad).
- **AI som gör jobbet.** Kvitton och leverantörsfakturor läses av, banktransaktioner konteras automatiskt utifrån regler och tidigare bokningar, och assistenten svarar på frågor om bolagets siffror. AI:n föreslår och läser; människan bokför och godkänner.
- **Enkelt pris.** Grundpris per bolag plus ett pris per tilläggsmodul (`lib/billing.ts`: 99 kr respektive 39 kr). Användare kostar inget. 30 dagars provperiod utan kort.

## Operating Context

- Svensk redovisning: BAS-kontoplanen, verifikationsserier utan luckor, rättelse i stället för ändring (BFL 5 kap), periodlås och räkenskapsår, momsdeklarationens rutor, AGI, SIE 4, ROT/RUT, Peppol BIS 3, ISO 20022-betalfiler, BankID och Open Banking.
- Ägarens vardag: kvitto i handen, faktura som ska ut, attest som väntar, lön den 25:e. Konsultens vardag: avstämning, momsperiod, månadsbokslut, frågor till kunden.
- Översikten med att göra-listan är startpunkten: förfallna fakturor, attester, avstämningar och branschspecifika punkter samlas där. Veckomejl och pushnotiser pekar tillbaka dit.
- Menyn är uppdelad i Sälja, Köpa och betala, Bank, Lön och personal, Rapporter, Bokföring och Inställningar, plus sökning i allt (Ctrl+K). Med drygt 330 sidor är hittbarheten en känd svaghet: branschmodulerna ligger idag under Rapporter och ägarfrågor under Lön och personal.

## Capabilities and Constraints

- Roller och behörigheter: Ägare, Redovisningskonsult (kan begränsas per område), Anställd, Revisor. Menyn visar bara det tillåtna, och allt kontrolleras på servern.
- Moduler slås på per bolag; branschmodulerna registreras i menyn (`lib/nav.ts`) och har egna sidor under `app/c/[cid]/_m/`.
- Belopp hanteras i öre; datum i ISO-format. Svenska belopp visas med mellanslag som tusentalsavgränsare och komma som decimaltecken.
- Formulär fungerar utan JavaScript (server actions); meddelanden efter en åtgärd visas som flash.
- Bokförda verifikationer kan aldrig ändras eller raderas.
- Personnummer maskeras i gränssnittet.
- Ljust och mörkt tema via CSS-variabler i `app/globals.css`.

## Brand Commitments

- Namnet är **Ordna** (`lib/brand.ts`, `APP_NAME`).
- Rösten (härledd ur befintliga texter i appen, inte separat bekräftad) är vardaglig, saklig svenska: korta meningar, verb först i knappar, svenska fackord där användaren förväntar sig dem (verifikation, attest, momsdeklaration), inga anglicismer i onödan.

## Evidence on Hand

- Publik startsida, prissida och hjälpcenter (`components/Landing.tsx`, `app/priser`, `app/hjalp`).
- Ett demobolag med exempeldata som kan skapas och tas bort med ett klick (`lib/services/demo.ts`).
- Inga kundcitat, kundcase, kundlogotyper, användarsiffror eller pressomnämnanden finns. Framtida arbete får inte hitta på sådana.

## Product Principles

1. **Ägaren och konsulten i samma underlag.** Varje flöde ska fungera för den som fotar kvittot och för den som stämmer av det, utan att någon behöver skicka något utanför appen.
2. **Rätt enligt lagen, utan att användaren behöver kunna lagen.** Regler (moms, BFL, AGI) byggs in i flödet och förklaras på vardagssvenska där de påverkar ett val.
3. **Det som väntar först.** Översikten och att göra-listan styr; användaren ska inte behöva leta efter vad som behöver göras.
4. **Bredd utan trängsel.** Hundratals funktioner får aldrig göra det vanliga svårare att hitta; det bolaget inte använder ska inte synas.
5. **AI föreslår, människan bestämmer.** Automatiken sparar tid men varje bokföring går att se, förstå och rätta.

## Accessibility & Inclusion

- **WCAG 2.2 nivå AA** är ett uttalat krav för hela appen och den publika webbplatsen.
- **Mobilen först** för ägarens flöden: kvitto, attest, fakturor, översikt och Min sida ska fungera fullt ut på en telefon. Konsultens tunga flöden får vara optimerade för dator men måste fungera på mobil.
- **Svenska först.** Svenska är huvudspråket; engelska finns för fakturor till utländska kunder och som översättning av appen, och får vara ofullständig.
- Befintligt: hoppa till innehållet-länk, stöd för minskad rörelse (`prefers-reduced-motion`), etiketter (`aria-label`) på formulärfält.
