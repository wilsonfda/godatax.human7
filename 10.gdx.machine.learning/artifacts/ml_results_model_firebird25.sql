/* ============================================================================
   Relational model - Machine Learning run results (Firebird 2.5)
   Folder: 10.gdx.machine.learning/

   Persists, as real historical rows, the output of every execution of the two
   graph-ML skills in this folder:
     - GDX_SKILL_GODATAX_HUMAN7_LINK_PRED      (Model 1 - link prediction)
     - GDX_SKILL_GODATAX_HUMAN7_COMMUNITY_DETECT (Model 2 - community detection)

   Both skills already write a timestamped Markdown report to
   10.gdx.machine.learning/output/ on every real (non---dry-run) execution --
   this schema is an ADDITIONAL, structured record of the same results, not a
   replacement for the .md report (the .md stays the primary human-readable
   artifact; these tables make the same numbers queryable/joinable against the
   rest of the relational model).

   Design choices, consistent with the rest of this project's schema:
     - Every suggestion/community row keeps a nullable ID_* FK PLUS a text
       *_LABEL column, same pattern as GDX_PSY_SEPT_LEVEL_PSY_MAP /
       GDX_PSY_CHAKRA_VAR_MAP / GDX_TA_WAY_SEPT_MAP: a label that cannot be
       resolved to a live catalog row is still recorded verbatim, never
       dropped or guessed into a wrong FK.
     - Each run header table carries a UNIQUE SOURCE_REPORT_FILE -- loading
       the same .md report twice (or a skill run racing a backfill) is a
       no-op, not a duplicate.
     - Nothing here is ever back-filled with invented data: a column with no
       value in the source report (or no match in the catalog) stays NULL.

   Prerequisite: 2.relational.model.psychometrics/psychometrics_model_firebird25.sql,
   3.septenary.constitution/septenary_constitution_model_firebird25.sql and
   12.gdx.virtology/virtology_model_firebird25.sql already applied (GDX_PSY_STUDY,
   GDX_PSY_VARIABLE, GDX_PSY_INSTRUMENT, GDX_PSY_SEPTENARY_LEVEL and GDX_VT_VIRTUE
   must exist for the FKs below).

   Applying this file:
     - By hand: isql -i ml_results_model_firebird25.sql <database>
     - Programmatically, idempotently, against local and/or web: see
       ../artifacts/apply_ml_results_ddl.js in this same folder (checks
       RDB$RELATIONS before creating anything, so re-running it is a no-op).
   ============================================================================ */


/* ----------------------------------------------------------------------------
   1) GDX_ML_LINK_PRED_RUN -- one row per GDX_SKILL_GODATAX_HUMAN7_LINK_PRED
      execution that wrote a report (header: study, method, counts).
   ---------------------------------------------------------------------------- */
CREATE TABLE GDX_ML_LINK_PRED_RUN (
  ID_RUN BIGINT NOT NULL,
  ID_STUDY BIGINT,
  STUDY_SLUG VARCHAR(120) NOT NULL,
  STUDY_TITLE VARCHAR(200),
  GENERATED_AT TIMESTAMP NOT NULL,
  EMBEDDING_METHOD VARCHAR(40) DEFAULT 'FastRP' NOT NULL,
  EMBEDDING_DIMENSIONS SMALLINT DEFAULT 32 NOT NULL,
  VARIABLE_NODE_COUNT INTEGER,
  LEVEL_NODE_COUNT INTEGER,
  VIRTUE_NODE_COUNT INTEGER,
  TOP_N SMALLINT DEFAULT 3 NOT NULL,
  SOURCE_REPORT_FILE VARCHAR(260) NOT NULL,
  CREATED_AT TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL,
  CONSTRAINT PK_GDX_ML_LPR PRIMARY KEY (ID_RUN),
  CONSTRAINT UQ_GDX_ML_LPR_FILE UNIQUE (SOURCE_REPORT_FILE),
  CONSTRAINT FK_GDX_ML_LPR_STUDY FOREIGN KEY (ID_STUDY)
    REFERENCES GDX_PSY_STUDY(ID_STUDY)
);

CREATE INDEX IX_GDX_ML_LPR_STUDY ON GDX_ML_LINK_PRED_RUN(ID_STUDY);

/* ----------------------------------------------------------------------------
   2) GDX_ML_LINK_PRED_TARGET -- one row per prediction TARGET (LEVEL or
      VIRTUE) within a run. A run writes at most 2 rows here (level is always
      present; virtue only since the 2026-10-15 extension, and only once
      GDX_VT_VARIABLE_VIRTUE_MAP has at least one row to train on).
   ---------------------------------------------------------------------------- */
CREATE TABLE GDX_ML_LINK_PRED_TARGET (
  ID_TARGET BIGINT NOT NULL,
  ID_RUN BIGINT NOT NULL,
  TARGET_TYPE VARCHAR(10) NOT NULL,
  POSITIVE_EXAMPLE_COUNT INTEGER NOT NULL,
  NEGATIVE_EXAMPLE_COUNT INTEGER NOT NULL,
  AUCPR_TEST NUMERIC(6,4),
  AUCPR_VALIDATION_AVG NUMERIC(6,4),
  UNMAPPED_VARIABLE_COUNT INTEGER NOT NULL,
  TRAINED SMALLINT DEFAULT 1 NOT NULL,
  CONSTRAINT PK_GDX_ML_LPT PRIMARY KEY (ID_TARGET),
  CONSTRAINT UQ_GDX_ML_LPT UNIQUE (ID_RUN, TARGET_TYPE),
  CONSTRAINT FK_GDX_ML_LPT_RUN FOREIGN KEY (ID_RUN)
    REFERENCES GDX_ML_LINK_PRED_RUN(ID_RUN),
  CONSTRAINT CK_GDX_ML_LPT_TYPE CHECK (TARGET_TYPE IN ('LEVEL','VIRTUE')),
  CONSTRAINT CK_GDX_ML_LPT_TRAINED CHECK (TRAINED IN (0,1))
);

/* ----------------------------------------------------------------------------
   3) GDX_ML_LINK_PRED_SUGGESTION -- one row per (unmapped variable, rank)
      candidate line of the report's ranked tables. ID_SEPTENARY_LEVEL is only
      ever populated when the parent target is LEVEL; ID_VIRTUE only when it
      is VIRTUE -- never both on the same row.
   ---------------------------------------------------------------------------- */
CREATE TABLE GDX_ML_LINK_PRED_SUGGESTION (
  ID_SUGGESTION BIGINT NOT NULL,
  ID_TARGET BIGINT NOT NULL,
  ID_VARIABLE BIGINT,
  VARIABLE_LABEL VARCHAR(200) NOT NULL,
  RANK_NUM SMALLINT NOT NULL,
  ID_SEPTENARY_LEVEL BIGINT,
  ID_VIRTUE BIGINT,
  CANDIDATE_LABEL VARCHAR(200) NOT NULL,
  PROBABILITY NUMERIC(9,6) NOT NULL,
  CONSTRAINT PK_GDX_ML_LPS PRIMARY KEY (ID_SUGGESTION),
  CONSTRAINT UQ_GDX_ML_LPS UNIQUE (ID_TARGET, VARIABLE_LABEL, RANK_NUM),
  CONSTRAINT FK_GDX_ML_LPS_TARGET FOREIGN KEY (ID_TARGET)
    REFERENCES GDX_ML_LINK_PRED_TARGET(ID_TARGET),
  CONSTRAINT FK_GDX_ML_LPS_VARIABLE FOREIGN KEY (ID_VARIABLE)
    REFERENCES GDX_PSY_VARIABLE(ID_VARIABLE),
  CONSTRAINT FK_GDX_ML_LPS_LEVEL FOREIGN KEY (ID_SEPTENARY_LEVEL)
    REFERENCES GDX_PSY_SEPTENARY_LEVEL(ID_SEPTENARY_LEVEL),
  CONSTRAINT FK_GDX_ML_LPS_VIRTUE FOREIGN KEY (ID_VIRTUE)
    REFERENCES GDX_VT_VIRTUE(ID_VIRTUE),
  CONSTRAINT CK_GDX_ML_LPS_RANK CHECK (RANK_NUM >= 1)
);

CREATE INDEX IX_GDX_ML_LPS_TARGET ON GDX_ML_LINK_PRED_SUGGESTION(ID_TARGET);
CREATE INDEX IX_GDX_ML_LPS_VARIABLE ON GDX_ML_LINK_PRED_SUGGESTION(ID_VARIABLE);
CREATE INDEX IX_GDX_ML_LPS_LEVEL ON GDX_ML_LINK_PRED_SUGGESTION(ID_SEPTENARY_LEVEL);
CREATE INDEX IX_GDX_ML_LPS_VIRTUE ON GDX_ML_LINK_PRED_SUGGESTION(ID_VIRTUE);

/* ----------------------------------------------------------------------------
   4) GDX_ML_COMMUNITY_RUN -- one row per GDX_SKILL_GODATAX_HUMAN7_COMMUNITY_DETECT
      execution that wrote a report.
   ---------------------------------------------------------------------------- */
CREATE TABLE GDX_ML_COMMUNITY_RUN (
  ID_RUN BIGINT NOT NULL,
  ID_STUDY BIGINT,
  STUDY_SLUG VARCHAR(120) NOT NULL,
  STUDY_TITLE VARCHAR(200),
  GENERATED_AT TIMESTAMP NOT NULL,
  ALGORITHM VARCHAR(40) DEFAULT 'Louvain' NOT NULL,
  CROSS_CHECK_ALGORITHM VARCHAR(40) DEFAULT 'LabelPropagation' NOT NULL,
  TOTAL_NODE_COUNT INTEGER,
  NON_TRIVIAL_COMMUNITY_COUNT INTEGER,
  MATCH_COUNT INTEGER,
  SPANS_COUNT INTEGER,
  NO_LEVEL_COUNT INTEGER,
  SOURCE_REPORT_FILE VARCHAR(260) NOT NULL,
  CREATED_AT TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL,
  CONSTRAINT PK_GDX_ML_CDR PRIMARY KEY (ID_RUN),
  CONSTRAINT UQ_GDX_ML_CDR_FILE UNIQUE (SOURCE_REPORT_FILE),
  CONSTRAINT FK_GDX_ML_CDR_STUDY FOREIGN KEY (ID_STUDY)
    REFERENCES GDX_PSY_STUDY(ID_STUDY)
);

CREATE INDEX IX_GDX_ML_CDR_STUDY ON GDX_ML_COMMUNITY_RUN(ID_STUDY);

/* ----------------------------------------------------------------------------
   5) GDX_ML_COMMUNITY -- one row per non-trivial (size > 1) Louvain community
      found in a run, read against the septenary-level labels exactly as the
      report does (MATCH / SPANS / NONE).
   ---------------------------------------------------------------------------- */
CREATE TABLE GDX_ML_COMMUNITY (
  ID_COMMUNITY BIGINT NOT NULL,
  ID_RUN BIGINT NOT NULL,
  COMMUNITY_LOCAL_ID INTEGER NOT NULL,
  MEMBER_COUNT INTEGER NOT NULL,
  LPA_AGREEMENT_PCT NUMERIC(5,2),
  MATCH_TYPE VARCHAR(10) NOT NULL,
  ID_SEPTENARY_LEVEL BIGINT,
  MATCHED_LEVEL_LABELS VARCHAR(300),
  CONSTRAINT PK_GDX_ML_CD PRIMARY KEY (ID_COMMUNITY),
  CONSTRAINT UQ_GDX_ML_CD UNIQUE (ID_RUN, COMMUNITY_LOCAL_ID),
  CONSTRAINT FK_GDX_ML_CD_RUN FOREIGN KEY (ID_RUN)
    REFERENCES GDX_ML_COMMUNITY_RUN(ID_RUN),
  CONSTRAINT FK_GDX_ML_CD_LEVEL FOREIGN KEY (ID_SEPTENARY_LEVEL)
    REFERENCES GDX_PSY_SEPTENARY_LEVEL(ID_SEPTENARY_LEVEL),
  CONSTRAINT CK_GDX_ML_CD_MATCH CHECK (MATCH_TYPE IN ('MATCH','SPANS','NONE'))
);

CREATE INDEX IX_GDX_ML_CD_RUN ON GDX_ML_COMMUNITY(ID_RUN);
CREATE INDEX IX_GDX_ML_CD_LEVEL ON GDX_ML_COMMUNITY(ID_SEPTENARY_LEVEL);

/* ----------------------------------------------------------------------------
   6) GDX_ML_COMMUNITY_MEMBER -- the instrument(s)/variable(s) a community's
      report bullet list actually names (never the full raw node list -- the
      .md report itself only ever names instruments and variables per
      community, so that is the only membership granularity recorded here;
      construct/level/chakra nodes inside a community are read via
      GDX_ML_COMMUNITY's own MATCH_TYPE/level columns instead).
   ---------------------------------------------------------------------------- */
CREATE TABLE GDX_ML_COMMUNITY_MEMBER (
  ID_MEMBER BIGINT NOT NULL,
  ID_COMMUNITY BIGINT NOT NULL,
  MEMBER_TYPE VARCHAR(20) NOT NULL,
  ID_INSTRUMENT BIGINT,
  ID_VARIABLE BIGINT,
  MEMBER_LABEL VARCHAR(200) NOT NULL,
  CONSTRAINT PK_GDX_ML_CDM PRIMARY KEY (ID_MEMBER),
  CONSTRAINT UQ_GDX_ML_CDM UNIQUE (ID_COMMUNITY, MEMBER_TYPE, MEMBER_LABEL),
  CONSTRAINT FK_GDX_ML_CDM_COMMUNITY FOREIGN KEY (ID_COMMUNITY)
    REFERENCES GDX_ML_COMMUNITY(ID_COMMUNITY),
  CONSTRAINT FK_GDX_ML_CDM_INSTRUMENT FOREIGN KEY (ID_INSTRUMENT)
    REFERENCES GDX_PSY_INSTRUMENT(ID_INSTRUMENT),
  CONSTRAINT FK_GDX_ML_CDM_VARIABLE FOREIGN KEY (ID_VARIABLE)
    REFERENCES GDX_PSY_VARIABLE(ID_VARIABLE),
  CONSTRAINT CK_GDX_ML_CDM_TYPE CHECK (MEMBER_TYPE IN ('INSTRUMENT','VARIABLE'))
);

CREATE INDEX IX_GDX_ML_CDM_COMMUNITY ON GDX_ML_COMMUNITY_MEMBER(ID_COMMUNITY);
CREATE INDEX IX_GDX_ML_CDM_INSTRUMENT ON GDX_ML_COMMUNITY_MEMBER(ID_INSTRUMENT);
CREATE INDEX IX_GDX_ML_CDM_VARIABLE ON GDX_ML_COMMUNITY_MEMBER(ID_VARIABLE);

/* ----------------------------------------------------------------------------
   Firebird 2.5: generators + BEFORE INSERT triggers for every surrogate key
   above (same convention as every other GDX_HUMAN DDL file in this project).
   ---------------------------------------------------------------------------- */
CREATE SEQUENCE SEQ_GDX_ML_LPR;
CREATE SEQUENCE SEQ_GDX_ML_LPT;
CREATE SEQUENCE SEQ_GDX_ML_LPS;
CREATE SEQUENCE SEQ_GDX_ML_CDR;
CREATE SEQUENCE SEQ_GDX_ML_CD;
CREATE SEQUENCE SEQ_GDX_ML_CDM;

SET TERM ^ ;

CREATE TRIGGER BI_GDX_ML_LPR FOR GDX_ML_LINK_PRED_RUN ACTIVE BEFORE INSERT POSITION 0 AS
BEGIN
  IF (NEW.ID_RUN IS NULL) THEN
    NEW.ID_RUN = NEXT VALUE FOR SEQ_GDX_ML_LPR;
END^

CREATE TRIGGER BI_GDX_ML_LPT FOR GDX_ML_LINK_PRED_TARGET ACTIVE BEFORE INSERT POSITION 0 AS
BEGIN
  IF (NEW.ID_TARGET IS NULL) THEN
    NEW.ID_TARGET = NEXT VALUE FOR SEQ_GDX_ML_LPT;
END^

CREATE TRIGGER BI_GDX_ML_LPS FOR GDX_ML_LINK_PRED_SUGGESTION ACTIVE BEFORE INSERT POSITION 0 AS
BEGIN
  IF (NEW.ID_SUGGESTION IS NULL) THEN
    NEW.ID_SUGGESTION = NEXT VALUE FOR SEQ_GDX_ML_LPS;
END^

CREATE TRIGGER BI_GDX_ML_CDR FOR GDX_ML_COMMUNITY_RUN ACTIVE BEFORE INSERT POSITION 0 AS
BEGIN
  IF (NEW.ID_RUN IS NULL) THEN
    NEW.ID_RUN = NEXT VALUE FOR SEQ_GDX_ML_CDR;
END^

CREATE TRIGGER BI_GDX_ML_CD FOR GDX_ML_COMMUNITY ACTIVE BEFORE INSERT POSITION 0 AS
BEGIN
  IF (NEW.ID_COMMUNITY IS NULL) THEN
    NEW.ID_COMMUNITY = NEXT VALUE FOR SEQ_GDX_ML_CD;
END^

CREATE TRIGGER BI_GDX_ML_CDM FOR GDX_ML_COMMUNITY_MEMBER ACTIVE BEFORE INSERT POSITION 0 AS
BEGIN
  IF (NEW.ID_MEMBER IS NULL) THEN
    NEW.ID_MEMBER = NEXT VALUE FOR SEQ_GDX_ML_CDM;
END^

SET TERM ; ^
