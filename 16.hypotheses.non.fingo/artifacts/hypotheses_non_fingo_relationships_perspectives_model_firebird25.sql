/* ============================================================================
   Relational model - Relationships between perspectives (Firebird 2.5)
   Module: 16.hypotheses.non.fingo

   Prerequisite: hypotheses_non_fingo_feature_space_model_firebird25.sql (F1)
   already applied, AND F1_GDX_SKILL_MULTIDIMENSIONAL_FEATURE_SPACE must have
   already produced at least one GDX_HNF_FEATURE_SPACE_RUN with
   NORMALIZATION_METHOD='ZSCORE' for the study in question -- this module has
   nothing to regress otherwise.

   This module implements F7_RELATIONSHIPS_PERSPECTIVES: this project's own
   layer for the question "how do perspectives relate to one another?" --
   split, as the design discussion itself splits it, into (a) the Knowledge
   Graph's own role as the integration mechanism (section 11, already a real,
   separate deliverable one layer up -- see below) and (b) three concrete
   regression formulations that combine real per-person perspective scores
   into one outcome (section 11.1):

     y = b0 + b1*Psi + b2*Phi + b3*N + ... + e            ADDITIVE_LINEAR
     y = b0 + b1*Psi + b2*Phi + b12*(Psi*Phi) + e          LINEAR_WITH_INTERACTION
     y(t) = f_theta[Psi,Phi,N,B,A,C,E,M,t]                 GENERAL_NONLINEAR

   Section 11's own G=(V,E), G_i(t)=A(h_i(t),G_i): the Knowledge Graph (folder
   9.knowledge.graph) is ALREADY this project's own real, working
   implementation of "A" -- a graph integration mechanism built by live schema
   introspection, one node label per table and one relationship type per
   foreign key (see GDX_SKILL_GODATAX_HUMAN7_BY_SPU's own SKILL.md). This
   module does not rebuild or duplicate that graph; its own contribution to
   section 11's point is narrower and specific to this folder's own
   regression outputs: every relationship this module fits is explicitly
   tagged, permanently, as a STATISTICAL ASSOCIATION -- never a cause, never a
   philosophical interpretation -- the same distinction section 11 itself
   insists a Knowledge Graph must be able to audit ("associado
   estatisticamente a" vs. "causa" vs. "interpretado filosoficamente como").
   GDX_HNF_RELMODEL_RUN.RELATION_KIND carries a CHECK that it always equals
   'STATISTICAL_ASSOCIATION', the same permanent-refusal pattern this folder's
   own F5_GEOMETRIC_CURVATURE (SCALAR_CURVATURE_COMPUTED) and
   F6_TEMPORAL_DYNAMICS_PERSON_EVOLUTION (CAUSAL_CLAIM_MADE) already use for
   their own, different epistemic refusals.

   What Psi/Phi/etc. become concretely, for real data: this project's own
   GDX_HNF_PERSPECTIVE table groups real features into named perspectives
   (today, Psychometrics and Physiology are the only ones with any real
   feature at all). A perspective's own "scalar" regressor (what the document
   itself calls a "notacao de grupos", never automatically one number) is
   built here as the simple mean of that perspective's own real, already-
   frozen z(t) values for a person, across whichever of that perspective's
   candidate features are NOT reserved as the outcome -- a real, documented,
   non-fabricated aggregate, the same posture GDX_HNF_CDI_VALUE already takes
   toward collapsing many real z_j(t) into one real RMS number, applied here
   with a mean instead of an RMS because a composite scale score is
   conventionally a mean, not a displacement.

   A perspective is only included as a predictor when it has enough real,
   complete-case persons to make a coefficient meaningful at all (today: more
   than one person, the bare minimum for a variance to be defined) -- a
   perspective below that bar is EXCLUDED from the fitted model and the
   exclusion is recorded in MODEL_SCOPE_NOTE, never silently padded or
   imputed. In this project's own data today, Physiology (cardiac-coherence)
   has exactly one real person (per CLAUDE.md, "today only one person,
   SPSS-784, has both psychometric and cardiac-coherence data") -- far below
   that bar, so ADDITIVE_LINEAR and LINEAR_WITH_INTERACTION both end up using
   only the real perspective(s) that DO have enough coverage, and interaction
   terms (which need at least two qualifying perspectives) are not generated
   at all when fewer than two qualify.

   Two of the three formulas are REAL, FITTED computations (ordinary least
   squares against real per-person composite scores and a real per-person
   outcome); the third is a PERMANENT, schema-enforced non-computation, for
   the same reason F5_GEOMETRIC_CURVATURE never computes a true scalar
   curvature: "a funcao precisa ser definida, estimada e validada" (the
   function needs to be defined, estimated and validated) -- f_theta names a
   FAMILY of flexible functions (a neural network, a generalized additive
   model, ...), not a specific, already-defined formula; choosing, fitting
   and validating one is a separate, later decision this module does not make
   on this project's behalf. GDX_HNF_RELMODEL_RUN enforces this permanently:
   a GENERAL_NONLINEAR row always has every fit-output column NULL and
   PREDICTOR_COUNT/INTERACTION_COUNT at 0, enforced by a single-row CHECK.

   LINEAR_WITH_INTERACTION's own non-computation, by contrast, is NOT
   permanent -- it is a real, per-run consequence of how many perspectives
   currently qualify (today: fewer than two), and a future study (or a future
   run of this same skill, once more perspectives in this project carry real,
   population-scale data) could genuinely fit it. Its own
   PERSON_COUNT/INTERCEPT/... columns are simply NULL on such a run, with
   MODEL_SCOPE_NOTE explaining which perspective(s) were missing and why --
   no CHECK forces this one, since forcing it would make a future, genuinely
   fittable run impossible to record correctly.

   Per-term and per-person traceability: unlike a model summary that discards
   which real features actually composed each perspective's own score, this
   module stores the exact feature membership behind the outcome
   (GDX_HNF_RELMODEL_Y_FEATURE) and behind every term (GDX_HNF_RELMODEL_
   TERM_FEATURE), plus the real per-person outcome/fitted/residual triple
   (GDX_HNF_RELMODEL_VALUE) for every run that was actually fit -- never only
   the aggregate coefficients, the same "never only the aggregate" posture
   GDX_HNF_CDI_VALUE_DETAIL already takes one layer down.

   Integration with the prior skills in this folder, by design:
     - GDX_HNF_RELMODEL_RUN.ID_INPUT_FEATURE_RUN is a direct FK into
       GDX_HNF_FEATURE_SPACE_RUN (F1) -- this module never re-reads
       2.relational.model.psychometrics, 6.cardiac.coherence,
       7.multidimensional.database directly, and never re-normalizes a
       feature on its own; F1 has already done that work. "Reading the
       relational/BI/graph sources" for F7 is satisfied *transitively* for
       the relational/BI side, through an already-run F1 ZSCORE run, the same
       posture every later skill in this folder already takes.
     - "Reading the graph source" for F7 is satisfied by this module's own
       explicit acknowledgment, in its header and in RELATION_KIND, that
       9.knowledge.graph already IS this project's working integration
       mechanism (section 11's own "A") -- this module never re-implements or
       re-exports a graph of its own.
     - GDX_HNF_RELMODEL_TERM/GDX_HNF_RELMODEL_TERM_FEATURE key perspective
       membership by GDX_HNF_PERSPECTIVE (the same table F1's own GDX_HNF_
       FEATURE_DICTIONARY already groups every feature under) -- this module
       never invents a new perspective taxonomy.

   Surrogate keys: GDX_HNF_RELMODEL_RUN and GDX_HNF_RELMODEL_VALUE use a
   BIGINT primary key assigned by a BEFORE INSERT trigger from a dedicated
   sequence whenever inserted with that column left NULL -- same convention
   as every *_RUN/*_VALUE table in this folder. GDX_HNF_RELMODEL_TERM, GDX_HNF_
   RELMODEL_TERM_FEATURE and GDX_HNF_RELMODEL_Y_FEATURE are pure
   membership/detail tables and instead use a composite primary key with no
   sequence, same shape as GDX_HNF_CDI_RUN_FEATURE.

   Table prefix: every table below is GDX_HNF_RELMODEL_<ENTITY> ("relationship
   model", this module's own name for section 11.1's regression formulas),
   kept unambiguous next to GDX_HNF_CDI_* / GDX_HNF_CDIH_* (F4), GDX_HNF_REFPROF_*
   (F4_REFERENCE_PROFILES), GDX_HNF_VISDEPTH_* / GDX_HNF_DEPTHCURVE_* (F5) and
   GDX_HNF_TRAJECTORY_* (F6), while staying within Firebird 2.5's
   31-character identifier limit.

   Auxiliary object names (PK/FK/UQ/CK/IX/SEQ/trigger) use short per-table
   codes instead of the full table name, same reason and convention as every
   other schema in this folder:
     RELMODEL_RUN            -> RMRUN
     RELMODEL_TERM              -> RMTERM
     RELMODEL_TERM_FEATURE          -> RMTF
     RELMODEL_Y_FEATURE                 -> RMYF
     RELMODEL_VALUE                        -> RMVAL

   This script only creates tables/sequences/triggers/indexes -- no DML.
   ============================================================================ */


/* ----------------------------------------------------------------------------
   GDX_HNF_RELMODEL_RUN  (short code: RMRUN)
   One row per (study, outcome, model kind) execution. Re-running always
   creates a new row, never an update in place, exactly like every other
   *_RUN table in this folder.

   RELATION_KIND is CHECKed to always equal 'STATISTICAL_ASSOCIATION' --
   section 11's own permanent distinction, never a cause, never a
   philosophical interpretation. GENERAL_NONLINEAR rows are CHECKed to always
   leave every fit-output column NULL -- see file header for why this one
   refusal is permanent while LINEAR_WITH_INTERACTION's own absence of a fit
   is not.
   ---------------------------------------------------------------------------- */
CREATE TABLE GDX_HNF_RELMODEL_RUN (
  ID_RELMODEL_RUN BIGINT NOT NULL,
  ID_STUDY BIGINT NOT NULL,
  ID_INPUT_FEATURE_RUN BIGINT NOT NULL,
  OUTCOME_LABEL VARCHAR(200) NOT NULL,
  MODEL_KIND VARCHAR(30) NOT NULL,
  PREDICTOR_COUNT INTEGER NOT NULL,
  INTERACTION_COUNT INTEGER NOT NULL,
  PERSON_COUNT INTEGER,
  INTERCEPT NUMERIC(18,8),
  RESIDUAL_STD NUMERIC(18,8),
  R_SQUARED NUMERIC(18,8),
  RELATION_KIND VARCHAR(30) DEFAULT 'STATISTICAL_ASSOCIATION' NOT NULL,
  MODEL_SCOPE_NOTE BLOB SUB_TYPE TEXT NOT NULL,
  RUN_LABEL VARCHAR(160) NOT NULL,
  GENERATED_AT TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL,
  GENERATED_BY VARCHAR(120),
  NOTES BLOB SUB_TYPE TEXT,
  CONSTRAINT PK_GDX_HNF_RMRUN PRIMARY KEY (ID_RELMODEL_RUN),
  CONSTRAINT FK_GDX_HNF_RMRUN_STUDY FOREIGN KEY (ID_STUDY) REFERENCES GDX_PSY_STUDY(ID_STUDY),
  CONSTRAINT FK_GDX_HNF_RMRUN_FRUN FOREIGN KEY (ID_INPUT_FEATURE_RUN) REFERENCES GDX_HNF_FEATURE_SPACE_RUN(ID_RUN),
  CONSTRAINT CK_GDX_HNF_RMRUN_KIND CHECK (MODEL_KIND IN ('ADDITIVE_LINEAR','LINEAR_WITH_INTERACTION','GENERAL_NONLINEAR')),
  CONSTRAINT CK_GDX_HNF_RMRUN_RELKIND CHECK (RELATION_KIND = 'STATISTICAL_ASSOCIATION'),
  CONSTRAINT CK_GDX_HNF_RMRUN_PREDC CHECK (PREDICTOR_COUNT >= 0),
  CONSTRAINT CK_GDX_HNF_RMRUN_INTC CHECK (INTERACTION_COUNT >= 0),
  CONSTRAINT CK_GDX_HNF_RMRUN_PERSC CHECK (PERSON_COUNT IS NULL OR PERSON_COUNT > 0),
  CONSTRAINT CK_GDX_HNF_RMRUN_RESID CHECK (RESIDUAL_STD IS NULL OR RESIDUAL_STD >= 0),
  -- Fit-output columns are either all present or all absent -- never a partial, inconsistent fit.
  CONSTRAINT CK_GDX_HNF_RMRUN_FITCONS CHECK (
    (PERSON_COUNT IS NULL AND INTERCEPT IS NULL) OR
    (PERSON_COUNT IS NOT NULL AND INTERCEPT IS NOT NULL)
  ),
  -- The permanent refusal: GENERAL_NONLINEAR never has a real fit recorded against it.
  CONSTRAINT CK_GDX_HNF_RMRUN_NOFIT CHECK (
    MODEL_KIND <> 'GENERAL_NONLINEAR' OR
    (PERSON_COUNT IS NULL AND INTERCEPT IS NULL AND RESIDUAL_STD IS NULL AND R_SQUARED IS NULL
     AND PREDICTOR_COUNT = 0 AND INTERACTION_COUNT = 0)
  )
);

CREATE INDEX IX_GDX_HNF_RMRUN_STUDY ON GDX_HNF_RELMODEL_RUN(ID_STUDY);
CREATE INDEX IX_GDX_HNF_RMRUN_FRUN ON GDX_HNF_RELMODEL_RUN(ID_INPUT_FEATURE_RUN);

CREATE SEQUENCE SEQ_GDX_HNF_RMRUN;

SET TERM ^ ;

CREATE TRIGGER BI_GDX_HNF_RMRUN FOR GDX_HNF_RELMODEL_RUN ACTIVE BEFORE INSERT POSITION 0 AS
BEGIN
  IF (NEW.ID_RELMODEL_RUN IS NULL) THEN
    NEW.ID_RELMODEL_RUN = NEXT VALUE FOR SEQ_GDX_HNF_RMRUN;
END^

SET TERM ; ^

COMMIT;


/* ----------------------------------------------------------------------------
   GDX_HNF_RELMODEL_Y_FEATURE  (short code: RMYF)
   Which GDX_HNF_FEATURE_DICTIONARY rows actually composed the real outcome
   y for this run (the mean of their own real z(t) values, per person) -- so
   a human can always recover exactly what y means without re-deriving it
   from a free-text label.
   ---------------------------------------------------------------------------- */
CREATE TABLE GDX_HNF_RELMODEL_Y_FEATURE (
  ID_RELMODEL_RUN BIGINT NOT NULL,
  FEATURE_ORDER INTEGER NOT NULL,
  ID_FEATURE BIGINT NOT NULL,
  CONSTRAINT PK_GDX_HNF_RMYF PRIMARY KEY (ID_RELMODEL_RUN, ID_FEATURE),
  CONSTRAINT FK_GDX_HNF_RMYF_RUN FOREIGN KEY (ID_RELMODEL_RUN) REFERENCES GDX_HNF_RELMODEL_RUN(ID_RELMODEL_RUN),
  CONSTRAINT FK_GDX_HNF_RMYF_FEAT FOREIGN KEY (ID_FEATURE) REFERENCES GDX_HNF_FEATURE_DICTIONARY(ID_FEATURE),
  CONSTRAINT UQ_GDX_HNF_RMYF_ORDER UNIQUE (ID_RELMODEL_RUN, FEATURE_ORDER)
);

CREATE INDEX IX_GDX_HNF_RMYF_FEAT ON GDX_HNF_RELMODEL_Y_FEATURE(ID_FEATURE);

COMMIT;


/* ----------------------------------------------------------------------------
   GDX_HNF_RELMODEL_TERM  (short code: RMTERM)
   One row per (run, regression term): a MAIN_EFFECT term is one perspective's
   own real composite score; an INTERACTION term is the product of two real
   composite scores (ID_PERSPECTIVE_2 is then required). COEFFICIENT is
   always a real, fitted beta -- rows for a run that was never fit (see
   GDX_HNF_RELMODEL_RUN above) simply do not exist here.
   ---------------------------------------------------------------------------- */
CREATE TABLE GDX_HNF_RELMODEL_TERM (
  ID_RELMODEL_RUN BIGINT NOT NULL,
  TERM_ORDER INTEGER NOT NULL,
  TERM_KIND VARCHAR(15) NOT NULL,
  ID_PERSPECTIVE_1 BIGINT NOT NULL,
  ID_PERSPECTIVE_2 BIGINT,
  FEATURE_COUNT_1 INTEGER NOT NULL,
  FEATURE_COUNT_2 INTEGER,
  COEFFICIENT NUMERIC(18,8) NOT NULL,
  CONSTRAINT PK_GDX_HNF_RMTERM PRIMARY KEY (ID_RELMODEL_RUN, TERM_ORDER),
  CONSTRAINT FK_GDX_HNF_RMTERM_RUN FOREIGN KEY (ID_RELMODEL_RUN) REFERENCES GDX_HNF_RELMODEL_RUN(ID_RELMODEL_RUN),
  CONSTRAINT FK_GDX_HNF_RMTERM_P1 FOREIGN KEY (ID_PERSPECTIVE_1) REFERENCES GDX_HNF_PERSPECTIVE(ID_PERSPECTIVE),
  CONSTRAINT FK_GDX_HNF_RMTERM_P2 FOREIGN KEY (ID_PERSPECTIVE_2) REFERENCES GDX_HNF_PERSPECTIVE(ID_PERSPECTIVE),
  CONSTRAINT CK_GDX_HNF_RMTERM_KIND CHECK (TERM_KIND IN ('MAIN_EFFECT','INTERACTION')),
  CONSTRAINT CK_GDX_HNF_RMTERM_P2 CHECK (
    (TERM_KIND = 'MAIN_EFFECT' AND ID_PERSPECTIVE_2 IS NULL AND FEATURE_COUNT_2 IS NULL) OR
    (TERM_KIND = 'INTERACTION' AND ID_PERSPECTIVE_2 IS NOT NULL AND FEATURE_COUNT_2 IS NOT NULL)
  ),
  CONSTRAINT CK_GDX_HNF_RMTERM_FC1 CHECK (FEATURE_COUNT_1 > 0),
  CONSTRAINT CK_GDX_HNF_RMTERM_FC2 CHECK (FEATURE_COUNT_2 IS NULL OR FEATURE_COUNT_2 > 0)
);

CREATE INDEX IX_GDX_HNF_RMTERM_P1 ON GDX_HNF_RELMODEL_TERM(ID_PERSPECTIVE_1);
CREATE INDEX IX_GDX_HNF_RMTERM_P2 ON GDX_HNF_RELMODEL_TERM(ID_PERSPECTIVE_2);

COMMIT;


/* ----------------------------------------------------------------------------
   GDX_HNF_RELMODEL_TERM_FEATURE  (short code: RMTF)
   Which GDX_HNF_FEATURE_DICTIONARY rows actually composed one term's own
   perspective composite(s). PERSPECTIVE_SLOT=1 always refers to
   GDX_HNF_RELMODEL_TERM.ID_PERSPECTIVE_1; PERSPECTIVE_SLOT=2 (only present
   for an INTERACTION term) refers to ID_PERSPECTIVE_2.
   ---------------------------------------------------------------------------- */
CREATE TABLE GDX_HNF_RELMODEL_TERM_FEATURE (
  ID_RELMODEL_RUN BIGINT NOT NULL,
  TERM_ORDER INTEGER NOT NULL,
  PERSPECTIVE_SLOT SMALLINT NOT NULL,
  FEATURE_ORDER INTEGER NOT NULL,
  ID_FEATURE BIGINT NOT NULL,
  CONSTRAINT PK_GDX_HNF_RMTF PRIMARY KEY (ID_RELMODEL_RUN, TERM_ORDER, PERSPECTIVE_SLOT, ID_FEATURE),
  CONSTRAINT FK_GDX_HNF_RMTF_TERM FOREIGN KEY (ID_RELMODEL_RUN, TERM_ORDER) REFERENCES GDX_HNF_RELMODEL_TERM(ID_RELMODEL_RUN, TERM_ORDER),
  CONSTRAINT FK_GDX_HNF_RMTF_FEAT FOREIGN KEY (ID_FEATURE) REFERENCES GDX_HNF_FEATURE_DICTIONARY(ID_FEATURE),
  CONSTRAINT CK_GDX_HNF_RMTF_SLOT CHECK (PERSPECTIVE_SLOT IN (1, 2))
);

CREATE INDEX IX_GDX_HNF_RMTF_FEAT ON GDX_HNF_RELMODEL_TERM_FEATURE(ID_FEATURE);

COMMIT;


/* ----------------------------------------------------------------------------
   GDX_HNF_RELMODEL_VALUE  (short code: RMVAL)
   One row per (run, complete-case person): the real outcome y, the model's
   own real fitted value, and the real residual -- only ever written for a
   run that was actually fit (GDX_HNF_RELMODEL_RUN.PERSON_COUNT IS NOT NULL).
   ---------------------------------------------------------------------------- */
CREATE TABLE GDX_HNF_RELMODEL_VALUE (
  ID_RELMODEL_VALUE BIGINT NOT NULL,
  ID_RELMODEL_RUN BIGINT NOT NULL,
  ID_PERSON BIGINT NOT NULL,
  OUTCOME_VALUE NUMERIC(18,8) NOT NULL,
  FITTED_VALUE NUMERIC(18,8) NOT NULL,
  RESIDUAL NUMERIC(18,8) NOT NULL,
  CONSTRAINT PK_GDX_HNF_RMVAL PRIMARY KEY (ID_RELMODEL_VALUE),
  CONSTRAINT FK_GDX_HNF_RMVAL_RUN FOREIGN KEY (ID_RELMODEL_RUN) REFERENCES GDX_HNF_RELMODEL_RUN(ID_RELMODEL_RUN),
  CONSTRAINT FK_GDX_HNF_RMVAL_PERSON FOREIGN KEY (ID_PERSON) REFERENCES GDX_PSY_PERSON(ID_PERSON),
  CONSTRAINT UQ_GDX_HNF_RMVAL UNIQUE (ID_RELMODEL_RUN, ID_PERSON)
);

CREATE INDEX IX_GDX_HNF_RMVAL_RUN ON GDX_HNF_RELMODEL_VALUE(ID_RELMODEL_RUN);
CREATE INDEX IX_GDX_HNF_RMVAL_PERSON ON GDX_HNF_RELMODEL_VALUE(ID_PERSON);

CREATE SEQUENCE SEQ_GDX_HNF_RMVAL;

SET TERM ^ ;

CREATE TRIGGER BI_GDX_HNF_RMVAL FOR GDX_HNF_RELMODEL_VALUE ACTIVE BEFORE INSERT POSITION 0 AS
BEGIN
  IF (NEW.ID_RELMODEL_VALUE IS NULL) THEN
    NEW.ID_RELMODEL_VALUE = NEXT VALUE FOR SEQ_GDX_HNF_RMVAL;
END^

SET TERM ; ^

COMMIT;
