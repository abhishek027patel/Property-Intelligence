# Design Studio 3D: full build plan

> **In use since 23 Dec 2026** (owner). The plan below is the owner's text. Where the code or the SSOT says otherwise, this list wins:
>
> 1. **One library, not three.** The 3D view uses `three` alone. `@react-three/fiber` and `drei` would add code to every phone for things the view does not need.
> 2. **Walls.** `wallParts()` finds shared walls but does not cut doors and windows, so `packages/design-3d/src/walls.ts` does both. Bathroom windows have a higher sill (1,300 mm) and a balcony has a low wall (1,050 mm): usual sizes, not measured.
> 3. **Files.** `scene.ts`, `walls.ts` and `furniture.ts` are plain functions; `draw.ts` draws; `view-3d.tsx` is the component (`@pi/design-3d/view`).
> 4. **Brands (decision 1, open).** SSOT 137.14 asks for a neutral platform with no forced product; it does not forbid naming brands. The owner decides before phase 3. Report findings never lead to paid products, whatever is decided.
> 5. **Upload safety** is built (section 50): malware scanning and removing location data from photos.
> 6. **Step 4e** (a room from photos only) is not planned for the first release.
>
> 7. **Phase 2.** Tile and floor patterns are drawn in code from the design's colours and sizes, using the patterns in the owner's Villa Aranya file as the guide; no picture from that file is in the product. Lights change with one step, `setLights` (all the lights of a room), instead of `addLight`, `updateLight` and `removeLight`. `productId` waits for phase 3, and window heights stay usual sizes.
>
> 8. **Phase 3.** Free or owned 3D sources only for now (owner, 23 Dec 2026): CC0, CC BY with credit, our own work, or a brand's written permission. Paid royalty-free licences are not accepted, because the Studio sends 3D files to the customer's browser. A brand's name needs that brand's written permission. Products live in one record (variants, prices and rights inside it) rather than four tables, like the rest of the API. Start with 20 products, not 50.
>
> 9. **Phase 4 starts on the customer's device.** Steps 4a, 4b and 4d work first without uploads or AI: colours are read, and rooms are drawn over the plan, in the browser. Nothing leaves the device, so there is nothing to scan, consent to or delete. Uploads, AI reading and 4c (a restyled picture) come after, with point 5 first.
>
> 10. **Phase 5.** The worker asks the API for work instead of being called, so it can stand on any machine and needs no database or storage keys. It builds its scene with the 3D view's own code. Five images a day for each customer until free and paid limits are decided (section 11, decision 5). `scene.py` is GPL, because it uses Blender's Python interface.
>
> Progress: phase 5 is built (section 52), apart from 360° views and a test on a graphics card. Phases 1 to 3 are built (`implementation-status.md`, sections 45 to 48; the first 20 products are still to be collected), and phase 4 up to safe uploads (sections 49 and 50); checks on real phones are still open.

**Date:** 23 December 2026
**Checked against:** `abhishek027patel/Property-Intelligence`, commit `11acb91`, and the Villa Aranya V5 prototype
**Goal:** let a customer build and change their home in 3D by chatting, using real furniture, TVs, tiles and lights, and starting from their own images

---

## 1. Summary

Do not start a new project. About half of this product already exists in the Property Intelligence repo, switched off behind `STUDIO_ENABLED`. This plan adds the missing half.

| Already built | Missing |
|---|---|
| Chat that changes the design, by rules and by AI | 3D view |
| Design stored as data, with every version saved | Real products (sofas, TVs, tiles) with photos and 3D models |
| 2D plan to scale, room arranging, kitchen and wardrobe designer | Floor, wall and light choices for each room |
| Parts list, cost ranges, quotes from makers | Starting from photos and floor plan images |
| Customer sign-in, file storage, choice of AI provider | Photo-quality images |

**Build order**

1. 3D view of designs that already exist
2. Finishes and lights
3. Product catalogue
4. Images as input
5. Photo-quality images
6. Test, then open the switch

**The main rule:** the design data is the only source of truth. Chat, 2D plan, 3D view, price list and photo-quality images all read the same data. The 3D view never keeps its own copy.

---

## 2. Choose how to use it

The 3D part is one shared package, so the same code works in all three cases.

| Route | Use it when | What you do |
|---|---|---|
| **A. Standalone Design Studio** | Anyone can design a home, with no inspection | Work in `frontend/studio`. This is the main route |
| **B. Feature inside Property Intelligence** | The customer has a property and a report | Open the same Studio from the property page. Measured rooms and condition notes already work |
| **C. Another project** | You want it in a different app | Follow section 12 |

**Recommendation:** build A first. B then needs little more than an entry button, because the Studio can already start from a delivered report.

---

## 3. Software and services

### 3.1 In the application

| Job | Use | Notes |
|---|---|---|
| Web app | Next.js 16, React 19, TypeScript | Already in the repo |
| 3D in the browser | `three`, `@react-three/fiber` v9, `@react-three/drei` v10 | Fiber v9 is the version for React 19. Version 10 was still an alpha in the releases found, so do not use it yet |
| API | Express modular monolith | Already in the repo |
| Database | PostgreSQL, one database per area (ADR-005) | Already in the repo |
| Sign-in | Keycloak | Already in the repo |
| Files | Local or S3-compatible storage | Already in the repo |
| AI for chat and image reading | Any provider through `LLM_PROVIDER` | Already in the repo. Image reading needs a model that accepts images |
| Photo restyling | An image model behind a new provider-neutral port | New. Choose after testing 2 or 3 on the same 20 room photos |

> An earlier suggestion in our chat was Supabase and Vercel. You do not need them. The repo already covers database, login and storage.

### 3.2 For making content

| Job | Use | Cost |
|---|---|---|
| Cleaning, resizing and exporting 3D models | Blender | Free |
| Shrinking models for phones | `gltf-transform` | Free |
| Generic furniture and materials | Poly Haven | Free, CC0 |
| Rough 3D model from a product photo | Meshy or Tripo | Paid. See 3.3 |
| Photo-quality images | Blender Cycles on a rented graphics card | Pay per use |
| Screen design | Figma | Free plan to start |

### 3.3 Running costs to expect

Prices were found on 23 December 2026. Check them again before you buy.

| Item | Price found | Source |
|---|---|---|
| Rented RTX 4090 | From $0.34 to $0.69 per hour, billed by the second | [Runpod](https://www.runpod.io/gpu/4090) |
| 3D model from a photo, Tripo API | About $0.30 each | [Startupik comparison](https://startupik.com/ai-3d-model-generation-cost-per-usable-asset/) |
| 3D model from a photo, Meshy API | 30 credits with standard texture | [Meshy pricing](https://docs.meshy.ai/api/pricing.md) |
| AI for each chat message | Depends on the model. Measure it | Your own usage records |

**Licence warning:** output from free plans can carry limits. A [Tripo article](https://www.tripo3d.ai/blog/meshy-capabilities-and-commercial-terms) says Tripo's free output is non-commercial, and Meshy's free output needs credit (CC BY 4.0). Read both providers' own terms, and use a paid plan for anything customers see.

---

## 4. How it fits together

```text
 Customer: chat · voice · photo · floor plan
                    |
                    v
   Rules first  -->  AI model if the rules are not enough
                    |
                    v
        Patch (only what changes)
                    |
                    v
   Design editor + checks  (sizes, overlaps, doors)
                    |
                    v
      DesignData, saved as a new version
        |          |           |            |
        v          v           v            v
     2D plan    3D view    Parts, cost   Photo-quality
                             quotes      image (queued)
                    ^
                    |
            Product catalogue
        (sizes, photos, 3D models)
```

**The AI never gives positions.** It says "add a TV in the living room" and the editor finds the place. This rule is already in `ai-design-change.ts`. Keep it.

---

## 5. New code

```text
packages/
  domain/src/
    design.ts              extend: surfaces, lights, productId
    catalog.ts             new: product types, fit checks, search
    design-surfaces.ts     new: finishes and tile patterns
    design-lights.ts       new: light types and safe limits
  design-3d/               new package: @pi/design-3d
    src/scene.ts           DesignData -> walls, floors, item positions (no React, easy to test)
    src/View3D.tsx         the React component
    src/finishes.ts        tile and material textures
    src/lights.ts          fixtures, day and night
    src/load-model.ts      safe model loading
frontend/studio/components/
    view-3d.tsx            loads the package only when 3D is opened
backend/monolith/src/modules/
    catalog/               products, search, admin
    design/                add images and renders
workers/render/            Blender job runner (Python)
```

**What to reuse from Villa Aranya V5**

| From V5 | Goes to |
|---|---|
| 9 generated tile patterns, with colour, grout, size and shine | `finishes.ts` |
| Wall coverings cut around doors and windows | `scene.ts` |
| Direct image decoding, which works under strict security settings | `load-model.ts` |
| Resizing models to real width | `load-model.ts` |
| Day, evening and night lighting, beams, lamp glow | `lights.ts` |
| Pool water, waterfall and jets | Keep for the later outdoor phase |
| Blender export and render scripts | `workers/render` |

**Leave out:** V5's side panel of options. The Studio is chat first, with no option pickers. The chat and clicking an item do the same work.

---

## 6. Data changes

Every new field is optional, so existing designs keep opening.

```ts
type SurfaceFinish = {
  finishId: string;                 // "oak-plank", "encaustic", or a catalogue finish
  colours?: string[];               // #RRGGBB: main, second, grout
  sizeMm?: number;                  // width of one tile or plank
  shine?: number;                   // 0 to 1
  productId?: string;               // a real tile from the catalogue
};

type LightPoint = {
  id: string; roomId: string;
  kind: "AMBIENT" | "TASK" | "ACCENT";          // SSOT 137.11
  fixture: "DOWNLIGHT" | "PENDANT" | "STRIP" | "WALL" | "FLOOR_LAMP";
  x: number; y: number; heightMm: number;
  kelvin: number;                   // 2200 to 6500
  brightness: number;               // 0 to 1
  productId?: string;
};

// Added to existing types
DesignRoom.surfaces?:  { floor?: SurfaceFinish; walls?: SurfaceFinish };
DesignItem.productId?: string;
DesignItem.variantId?: string;      // colour or fabric
DesignOpening.sillMm?: number;      // windows
DesignOpening.heightMm?: number;
DesignData.lights?:    LightPoint[];
```

**New patch steps:** `setSurface`, `addLight`, `updateLight`, `removeLight`, `setProduct`.

**New tables**

| Area | Table | Holds |
|---|---|---|
| `catalog` (new database) | `products` | Name, brand, type, size in mm, status, source, licence |
| | `product_variants` | Colour, finish, photos |
| | `product_assets` | 3D model for phone and computer, thumbnail, checksum |
| | `product_prices` | Price in rupees, city, source, date checked |
| `design` | `images` | Customer photos and floor plans, purpose, consent, delete date |
| | `renders` | Design version, camera, status, file, label "Conceptual" |

**Copy the product's name and size into the design when it is chosen.** If a brand later stops or changes the product, old designs must still open the same way.

---

## 7. Build phases

Sizes compare the phases with each other. They are not dates.

### Phase 1: 3D view of today's designs (medium)

No database change, no AI and no products needed.

**Build**
- [ ] Create `packages/design-3d`, with `scene.ts` as plain functions
- [ ] Convert millimetres to metres: plan `x` becomes 3D `x`, plan `y` becomes 3D `z`
- [ ] Turn items: `rotation.y = -rotation` in degrees. At rotation 0 the front faces plan `+y`
- [ ] Draw each shared wall once, using `wallParts()`
- [ ] Show simple, correctly sized shapes for all 24 item types
- [ ] Reuse `fitOf()` so wardrobes and kitchens show their real insides
- [ ] Add a "Plan / 3D" switch next to the current plan
- [ ] Add orbit, zoom, trackpad, "stand in this room", and roof off
- [ ] Clicking an item selects it, exactly as on the plan
- [ ] Animate only what changed after a chat message

**Default heights where the data has none.** Show the "Approximate" label.

| Item | Default |
|---|---|
| Ceiling | 2,900 mm, as in the current templates |
| Door | 2,100 mm high |
| Window | 900 mm sill, 1,200 mm high |
| Walls | 230 mm outside, 115 mm inside, for drawing only |

**Done when**
- [ ] The 1BHK and 2BHK templates look right in 3D
- [ ] "Make the sofa bigger" changes the plan and 3D together
- [ ] Rooms not yet joined up show the existing message, not an invented home
- [ ] The first page stays inside the existing 190 KB budget, with 3D loaded only when opened
- [ ] It works with a keyboard, and the 2D plan stays as the accessible version

### Phase 2: finishes and lights (medium)

**Build**
- [ ] Add surfaces and lights to the data, patches and checks
- [ ] Move the V5 tile patterns and materials into the package
- [ ] Chat rules for simple requests: "white marble floor in the kitchen", "warm lights in the bedroom"
- [ ] Extend the AI reply format with surfaces and lights
- [ ] Add day, evening and night, by chat and one small button
- [ ] Add floor and wall areas by finish to the parts list

**Done when**
- [ ] 15 new test cases are added to `evals/design-change`, including Hindi and Hinglish
- [ ] Kitchen and bathroom floor area in the parts list matches the room sizes
- [ ] A lighting change never claims to be an electrical plan

### Phase 3: product catalogue (large)

**Build**
- [ ] The `catalog` module, database and search by type, size, colour and price
- [ ] Admin pages in Workforce: add, review, publish, retire
- [ ] A model pipeline: upload, check, shrink, thumbnail, approve
- [ ] "Fits / does not fit" from real sizes
- [ ] Chat: "show me TVs under 50,000 that fit this wall". Answers appear as product cards inside the chat
- [ ] TVs drawn from size alone, as an exact flat box with a screen
- [ ] Start with 50 products. See section 8

**Done when**
- [ ] Swapping a sofa changes 3D, plan, size and price list together
- [ ] Every price shows its source and date, and is never called a quote
- [ ] Every model has a recorded licence
- [ ] A missing model falls back to the simple shape, with no blank space

### Phase 4: images as input (large)

Build these in order. They get harder.

| Step | The customer uploads | They get | Reliability |
|---|---|---|---|
| 4a | A photo of a style they like | Colours, finishes and matching products | High |
| 4b | A photo of a product | Similar products from your catalogue | High |
| 4c | A photo of their room | A restyled picture, marked "Conceptual" | Medium. Not measured |
| 4d | A floor plan with sizes | A draft plan to correct and confirm | Medium |
| 4e | Room photos only | A rough room, after they give one known size | Low |

**Build**
- [ ] Safe upload: type and size checks, malware scan, location data removed
- [ ] A clear consent message before any image goes to an AI provider
- [ ] For 4d: show the draft over the original image, and ask about every unclear size
- [ ] Save nothing from 4d or 4e until the customer confirms
- [ ] Mark these rooms `ESTIMATED`, never `INSPECTOR`

**Done when**
- [ ] 4d is tested on at least 30 real Indian floor plans, and you have set a pass mark for wall and size errors
- [ ] Deleting a design also deletes its images
- [ ] An image containing written instructions cannot change how the AI behaves

### Phase 5: photo-quality images (medium)

**Build**
- [x] A job queue: request, waiting, rendering, ready, failed
- [x] A Blender worker that reads the design version and camera position
- [x] Save results by version, camera and time of day, so the same image is never made twice
- [x] A daily limit for each customer
- [ ] Later: 360° room views

**What we measured:** Villa Aranya's living hall took 512 seconds at 1600 × 900 on 2 processor cores with no graphics card. Test the same scene on a rented RTX card before setting prices.

**Done when**
- [x] The image shows the same furniture and finishes as the 3D view
- [x] Every image is marked "Conceptual"
- [x] A failed image never costs the customer their allowance

### Phase 6: finish and open (medium)

- [x] Animation and scroll effects on the start page, respecting "reduce motion"
- [x] Voice input, using speech to text into the same chat box
- [ ] Test on a low-cost Android phone, an iPhone and a laptop
- [ ] Pass the `design-change` AI evaluation with the chosen provider
- [ ] Legal review of consent, sharing and AI notices
- [ ] Deploy, then set `STUDIO_ENABLED=true` on the Studio and the API

### Later

Outdoor areas, gardens and pools · stairs and several floors · angled walls · designing together with an architect · AR view · mobile apps

---

## 8. Getting real products

### 8.1 First 50 products

| Group | Count | How to get the 3D model |
|---|---|---|
| TVs, 43 to 75 inch | 6 | Made from size. No model needed |
| Sofas and armchairs | 10 | Poly Haven, then brand files |
| Beds and side tables | 8 | Modelled in Blender. We found no good free bed |
| Tables and chairs | 8 | Poly Haven |
| Fridges, washing machines, microwaves | 6 | Modelled in Blender from size charts |
| Lights | 6 | Poly Haven and simple models |
| Tiles and floors | 6 | Image and size only. No model needed |

### 8.2 Where real branded products come from

1. **Ask the brand or a local dealer** for 3D files, photos and written permission. Best quality.
2. **Pay a 3D artist** to model from official sizes, with the brand's permission.
3. **AI from photos** for a first draft only. A person must check size, back and shape.

Do not copy photos, names or models from shopping sites without permission.

### 8.3 Rules for every model

| Rule | Limit |
|---|---|
| Format | GLB, metres, front facing `+z`, base at floor level |
| Size against the real product | Within 2% on width, depth and height |
| File for phones | Aim for under 300 KB; refused over 700 KB |
| File for computers | Aim for under 1.5 MB; refused over 2.5 MB |
| Textures | 512 px for phones, 1024 px for computers |
| Must record | Source, licence, date, who approved it |

In V5, 33 models at 512 px took about 6 MB in total, so the phone target is realistic.

---

## 9. Technical problems to avoid

These come from your code and from the bugs we hit in the prototype.

| Problem | Fix |
|---|---|
| The Studio's security policy allows `connect-src 'self'` only. Models from any other site will be **blocked** | Serve all models from the Studio's own address, through `/bff` or a new `/assets` route |
| The standard model loader reads images through `blob:` links, which the same policy blocks | Use the direct image decoding from V4.3 and V5 |
| Compressed models (Draco, Meshopt, KTX2) use WebAssembly, which `script-src` does not allow | Start with uncompressed GLB and WebP textures. Add `'wasm-unsafe-eval'` only after a security review |
| Showing another website's model file directly | Never do it. That caused the first download failure |
| Many separate small objects slow phones down | Join or repeat shapes, limit lights that cast shadows, and draw only when something changes |
| A phone runs out of memory | Load only the current room's detailed models, and release the rest |
| 3D not available on the device | Show the 2D plan with a short message |
| `Permissions-Policy` blocks camera and microphone | The microphone is allowed on the Studio only (voice, 24 Dec 2026). The camera stays blocked until it is needed |

**Speed targets**

| Measure | Target |
|---|---|
| First 3D picture on a mid-range Android phone | Under 4 seconds on 4G |
| Movement on that phone | 30 frames per second or more |
| Movement on a laptop | 60 frames per second |
| Simple chat change (rules) | Under 1 second |
| AI chat change | Under 8 seconds, with progress shown |

---

## 10. Privacy, safety and honesty

- [ ] Floor plans and room photos are sensitive. Keep them out of logs, events and analytics
- [ ] Tell the customer which kind of provider receives their image, and why
- [ ] Give one button that deletes the design and all its images
- [ ] Remove location data from photos
- [ ] Never train on customer designs without separate consent
- [ ] Every image says "Conceptual". Unmeasured rooms say "Approximate, confirm on site"
- [ ] Changes to walls, gas, water or wiring show "Needs a qualified professional"
- [ ] Call it "AI Designer", never "AI Architect"
- [ ] Ask a lawyer to check consent under India's data protection law before opening

---

## 11. Decisions you need to make

| # | Decision | My recommendation |
|---|---|---|
| 1 | Your plan says the platform stays neutral and names no seller. Real products name brands. Which rule wins? | Allow brands, but rank only by fit, price and the customer's request. Label anything paid |
| 2 | Will you sell products, or send people to sellers? | Send people to sellers first. Selling adds stock, returns and tax work |
| 3 | Which AI provider? | Run your 18 existing test cases on two or three, then choose |
| 4 | First city for prices | The city where you can visit dealers yourself |
| 5 | Free and paid limits | Free: 3D and chat with a daily limit. Paid: photo-quality images and on-site measuring |
| 6 | Outdoor areas in the first release? | No. Rooms first |

Decision 1 changes the written specification, so record it in SSOT section 137 before Phase 3.

---

## 12. Adding this to another project

**What to take**

| Part | Needed? |
|---|---|
| `packages/design-3d` | Always |
| `design*.ts` and `ai-design-change.ts` from `packages/domain`, with the files they import | Always |
| `modules/design` from the API | If you want saved versions |
| `modules/catalog` | If you want real products |
| `workers/render` | If you want photo-quality images |

**How it is used**

```tsx
import { View3D } from "@pi/design-3d";

<View3D
  data={design.data}               // the design to show
  products={productsById}          // sizes and model addresses
  selectedId={selectedId}
  onSelect={setSelectedId}
  timeOfDay="evening"
  quality="auto"
/>
```

**Three ways to connect**

| Way | Good for | Trade-off |
|---|---|---|
| Install the packages | Another React or Next.js app | Best result, shared upgrades |
| Link to the hosted Studio | Any website | Easiest. The customer leaves your page |
| Embed the Studio in a frame | WordPress or an older site | The Studio blocks this today (`frame-ancestors 'none'`). Allow named sites only |

**Steps**

1. Copy or install the packages.
2. Connect your own login by supplying an `ownerId`.
3. Run the `design` and `catalog` migrations.
4. Set the storage and AI settings.
5. Show `<View3D>` with a sample template.
6. Connect chat to `POST /v1/designs/{id}/messages`.

---

## 13. Testing

| What | How |
|---|---|
| Positions and walls | Unit tests on `scene.ts`: the 3D position must equal the plan position for all four rotations |
| Pictures | Compare screenshots of three fixed designs on every change |
| Chat | The existing 18 cases, plus new ones for finishes, lights and products |
| Models | Automatic check of size, file weight and licence before publishing |
| Security | Repeat the V5 test: block all outside addresses and confirm everything still loads |
| Accessibility | Keyboard, screen reader text and reduced motion |
| Real people | 5 homeowners design one room without help. Note every place they get stuck |

---

## 14. Measures of success

- Customers who reach a design they save
- Chat requests done correctly the first time
- Changes that are undone
- AI and image cost for each finished design
- Designs that become a quote request
- Products with a price checked in the last 90 days

---

## 15. Main risks

| Risk | What to do |
|---|---|
| Good product models take longer than the code | Start with 50 products, and use TVs and tiles that need no model |
| Customers expect a photo to become an exact home | Say what is measured and what is a guess, every time |
| AI cost grows with use | Rules first, daily limits, saved results |
| Low-cost phones struggle | Test on one from Phase 1, not at the end |
| Too much is built before anyone uses it | Show Phase 1 and 2 to 5 homeowners before starting Phase 3 |

---

## 16. First tasks

Do these in order. Each one can be a separate pull request.

1. [ ] Add this plan to `docs/product/`, and link it from SSOT 137
2. [ ] Create `packages/design-3d` with `scene.ts` and its tests
3. [ ] Draw floors, walls, doors and windows for the 2BHK template
4. [ ] Add simple shapes for all 24 item types
5. [ ] Add the "Plan / 3D" switch in `frontend/studio`, loaded on demand
6. [ ] Connect item selection both ways
7. [ ] Test on a real Android phone and record the speed
8. [ ] Show it to 5 people, then start Phase 2

**Instruction you can give to an AI coding tool for task 2**

> In the Property-Intelligence monorepo, create `packages/design-3d` (`@pi/design-3d`). Write `src/scene.ts` as pure functions with no React or Three.js import. Input: `DesignData` from `@pi/domain/design`. Output: floors, wall segments cut around doors and windows, and item boxes, in metres. Map plan x to 3D x, and plan y to 3D z. Item `rotation.y` is minus the plan rotation. Use `wallParts()` so a shared wall appears once. Use the default heights from section 7, Phase 1. Add tests for all four rotations, for shared walls, and for the 1BHK and 2BHK templates. Do not change `design.ts`. Follow the existing code style and keep `STUDIO_ENABLED` off.
