# Hypotheses Non Fingo — A Mathematical Framework for Multi-Perspective Human Data

*An introduction to this folder's own mathematical foundation.*

## What problem is this folder solving?

A person can be described from many angles at once: psychometric questionnaires, physiological
signals (heart-rate variability, respiration), behavior, environment, and — more speculatively —
consciousness, energy, and metaphysical frameworks. Mixing these naively (adding a heart rate to
a Likert score, say) produces nonsense. This folder proposes a single, explicit mathematical
architecture for combining heterogeneous human data into one feature space, with operations
(distances, trajectories, models) that are well-defined *once every step from raw observation to
final interpretation is written down and kept separate*.

The name of the principle this folder is built around — *Hypotheses non fingo*, "I feign no
hypotheses" — is a reminder to say plainly what was **observed**, what was **calculated**, and
what was **interpreted**, and never let one quietly stand in for another. A larger number is not
automatically a worse condition; a philosophical reading is not automatically a validated
measurement; a visual metaphor (a "deeper" drawing) is not automatically a physical quantity. This
document summarizes the framework's own closing chapters — the consolidated model equation, why
it is worth formalizing this way, the kinds of question it actually licenses, a short glossary,
and its own synthesis — as a plain-English map for anyone opening this folder for the first time.

## The consolidated model, in four steps

Every one of this folder's own skills (named `F1` through `F7`) is an instance of one of four
steps. Written as a chain:

```
z(t) = P[x(t)]          step 1 -- preparation and normalization
h(t) = f_theta[z(t)]     step 2 -- an optional learned representation
G(t) = A[h(t), G]        step 3 -- relational/graph organization
I(t) = J_eta[G(t), K]     step 4 -- interpretation
```

- **`x(t)`** is a raw observation: a person's answers, sensor readings, etc., at one moment or
  session.
- **`P`** (step 1, this folder's own `F1`) prepares and normalizes `x(t)` into `z(t)` — typically a
  z-score, standardized against an explicit reference mean/standard deviation. This is the step
  that makes a heart rate and a questionnaire score comparable at all.
- **`f_theta`** (step 2, `F2`) is an *optional* learned transformation of `z(t)` into a smaller
  representation `h(t)` (PCA, an autoencoder, ...). It can simply be the identity when no
  dimensionality reduction is used.
- **`A`** (step 3, `F3` through `F7`) organizes relations, distances, neighborhoods and
  trajectories, and connects them to a knowledge graph `G`. This is where distance/similarity
  (`F3`), the Curvature Depth Index and its reference profiles (`F4`, `F4_REFERENCE_PROFILES`),
  geometric-curvature caution (`F5`), temporal evolution (`F6`), and cross-perspective
  relationships (`F7`) all live.
- **`J_eta`** (step 4) is the interpretation mechanism that reads the graph `G(t)` against external
  ontologies `K` (philosophy, metaphysics, and other conceptual frameworks this project's sibling
  folders maintain). This step is deliberately kept separate from, and never confused with, steps
  1-3.

A broader, explicitly *conceptual* expression also appears in the framework's own discussion,
`D = f(Psi, Phi, C, E, M, chi)` — a way of naming "data as a function of many perspectives plus
context" in prose, not a physical law, not a validated index, and not a license to claim that
consciousness, energy or metaphysics were directly measured. Nothing in this folder computes `D`
as a number; it is a conceptual scaffold for the chain above, not a fifth step.

This chain is a **proposed architecture**, not a discovered natural law. It does not claim that
any of `P`, `f_theta`, `A` or `J_eta` is the *correct* function — only that naming each step, and
keeping its outputs traceable, is what lets later questions about any one of them be asked and
tested honestly.

## Why formalize it this way?

A shared feature-space language buys three things:

1. **Comparability.** The same vocabulary (distance, neighborhood, trajectory, interaction) applies
   whether the underlying features are psychometric, physiological, or anything else this project
   adds later.
2. **Refutable questions.** "Do these two instruments' scores actually associate?", "Does a
   learned representation predict an external outcome better than the raw features?", "Is the
   Curvature Depth Index sensitive to a real change, or just to noise?" all become questions with
   a real answer, not a matter of opinion.
3. **A traceable boundary between three levels** — empirical observation, statistical/computational
   construction, and philosophical/metaphysical interpretation. This is, by the framework's own
   account, the single most important advantage: not producing one impressive-looking score, but
   making it possible to say exactly which level any given claim belongs to.

Two concrete scientific comparisons this framework licenses — and which this folder's own skills
are built to support — are: comparing a linear model against a more flexible one on the *same*
training/validation split (`F7`'s own `ADDITIVE_LINEAR` vs. `LINEAR_WITH_INTERACTION`, with a
general nonlinear family deliberately left unfit until someone actually defines, estimates and
validates it), and comparing the original-feature-space index against the latent-space index for
stability and real-world relevance (`F4` vs. its latent-space sibling). Either comparison has to
be *measured*, never assumed.

## What kinds of hypotheses does this license — and what it never proves on its own

| Hypothesis | What you would actually observe | The honest reading |
|---|---|---|
| Psychometrics and physiology co-vary | A psychological scale alongside HRV/respiration | An association that may be confounded — never, by itself, a causal claim |
| A trajectory changes across sessions | A personal Curvature Depth Index, repeated under a fixed protocol | An observed change, not an automatic effect |
| A latent model adds information | `CDIx`, `CDIh`, and a real external outcome | Only a benefit if it beats a simple baseline — never presumed |
| An ontology helps explain a pattern | Relationships recorded in a knowledge graph | A semantic explanation, never validation of a metaphysical claim |
| An intervention accompanies a change | Questionnaires/sensors before and after | An effect claim needs a proper design and validation, not just a before/after pair |

**Measurement is not interpretation.** An ECG reading is a physiological measurement. A
questionnaire score is a psychometric score whose meaning depends on the instrument's own
validity. A reading about "levels of consciousness" or a metaphysical correspondence is not
equivalent to a physical measurement just because it was also assigned a number. Keeping that
difference visible — never letting an interpretive layer borrow the authority of a measured one —
is as much a part of this framework as any formula in it.

## A short glossary

| Term | What it means here |
|---|---|
| Feature | A descriptive variable, measured or operationalized |
| Perspective | A conceptual grouping of features (e.g. Psychometrics, Physiology) |
| Vector `x` | The ordered list of features describing one observation |
| z-score | A value standardized against a reference mean/standard deviation |
| Feature space | The set of possible vectors and the structure defined over them |
| Metric | The mathematical rule defining a distance |
| `CDIx` | RMS distance in the original, normalized feature space |
| `CDIh` | RMS distance in a transformed, latent space |
| Baseline | An explicitly defined reference profile |
| PCA | A linear transformation into components |
| Autoencoder | A model that learns a representation and its own reconstruction |
| Manifold | A mathematical space that locally resembles Euclidean space |
| Scalar curvature | The contraction of the Ricci tensor by a metric — a real, established quantity this project never computes without a defined manifold, metric and connection |
| Trajectory `gamma(t)` | A time-ordered sequence of profiles |
| Knowledge Graph | A graph of entities and semantic relations |
| Virtology | An external application/intervention layer whose questionnaires may feed the psychometric perspective (implemented in this project's own `12.gdx.virtology`, outside this folder) |

## Synthesis

GoDataX Human 7ph proposes representing observations from multiple human perspectives in one
mathematical feature space. Each participant, at each moment, is described by a vector of
measured or operationalized constructs. Once prepared and normalized, that vector supports
analyses of distance, covariance, clustering, and trajectories — and, only once a valid geometric
structure is actually established, properties of curvature. Learned latent representations are an
*optional alternative* to the original features, never evidence of a metaphysical dimension.

The Curvature Depth Index, at this stage, is defined as an RMS distance to a reference profile — a
personal CDI quantifies displacement from one's own baseline; a population CDI describes
departure from a reference population; a normative reference follows a specific instrument's own
documented properties. The name "Curvature Depth" borrows a visual metaphor (a deformed surface),
never a claim of identity with the physical curvature of space-time. Any statement about clinical,
psychological, ontological or transformative significance depends on independent evidence this
framework does not supply on its own.

Semantic integration preserves philosophical and metaphysical ontologies as traceable
interpretive layers, kept apart from measurement. The scientific value of the whole proposal rests
on its ability to generate testable hypotheses, compare models against honest baselines, study
longitudinal change, and respect the boundary between measurement and interpretation at every
step.

## Where each layer actually lives in this folder

| Layer | Skill(s) | What it computes |
|---|---|---|
| `F1` | `F1_GDX_SKILL_MULTIDIMENSIONAL_FEATURE_SPACE`, `F1_GDX_SKILL_MFS_GRAPH` | Assembles and normalizes `x(t)` into `z(t)` |
| `F2` | `F2_GDX_SKILL_LATENT_REPRESENTATIONS`, `F2_GDX_SKILL_LATENT_REP_GRAPH` | Learns `h(t)` (PCA, autoencoder, UMAP) |
| `F3` | `F3_GDX_SKILL_DISTANCE_SIMILARITY_PROFILES` (+ `_GRAPH`) | Distance/similarity between *observed* profiles |
| `F4` | `F4_CURV_DEPTH_KPI_ORIG_CHARACTERISTICS`, `F4_CURV_DEPTH_KPI_LATENT_SPACE`, `F4_CURV_DEPTH_KPI_COMPARE_MODEL` (+ their `_GRAPH` siblings) | The Curvature Depth Index, in both spaces, and their comparison |
| — | `F4_REFERENCE_PROFILES` (+ `_GRAPH`) | The three reference bases (personal, population, normative) and the two parallel indices |
| `F5` | `F5_GEOMETRIC_CURVATURE` (+ `_GRAPH`) | A real visual-depth rescaling and Gaussian dip curve — and a permanent refusal to compute a true scalar curvature |
| `F6` | `F6_TEMPORAL_DYNAMICS_PERSON_EVOLUTION` (+ `_GRAPH`) | A real per-session `CDIx` trajectory, its deltas and discrete velocity |
| `F7` | `F7_RELATIONSHIPS_PERSPECTIVES` (+ `_GRAPH`) | Real additive/interaction regressions between perspectives, and a permanent refusal to fit an undefined nonlinear family |

Each skill's own `SKILL.md` documents its exact formulas, what it reads from the skills before it,
and — just as importantly — what it will never do. This document is only the map; the detail lives
there.
