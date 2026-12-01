/* ============================================================================
   GDX_LIBERAL_ART_MAP -- the 7 liberal arts (Trivium/Quadrivium) as a
   cross-perspective bridge (Firebird 2.5)
   Module: 14.metaphysical.measuring.instrument

   Prerequisites (all already applied to the database):
     - 2.relational.model.psychometrics/psychometrics_model_firebird25.sql
       (GDX_PSY_INSTRUMENT, GDX_PSY_VARIABLE)
     - 3.septenary.constitution/septenary_constitution_model_firebird25.sql
       (GDX_PSY_SEPT_LEVEL_PSY_MAP)
     - 14.metaphysical.measuring.instrument/metaphysical_variable_chakra_map_firebird25.sql
       (GDX_PSY_CHAKRA_VAR_MAP)
     - 5.five.ways.tomas.aquino/five_ways_septenary_map_firebird25.sql +
       14.metaphysical.measuring.instrument/metaphysical_variable_way_map_firebird25.sql
       (GDX_TA_WAY_SEPT_MAP, already extended with ID_INSTRUMENT/ID_VARIABLE)
     - 12.gdx.virtology/virtology_model_firebird25.sql (GDX_VT_VARIABLE_VIRTUE_MAP)
     - 14.metaphysical.measuring.instrument/confirmation_fields_association_maps_firebird25.sql
       (NUMBER_CONFIRMATIONS/CONFIRMATION_BY/NAME_INSTITUTION on the first three)

   Context: the OT-7 "Purpose Orientation" metaphysical instrument
   (OT7_Instrumento_Metafisico.md, this folder) operationalizes the seven
   medieval liberal arts (Trivium: Grammar, Logic, Rhetoric; Quadrivium:
   Arithmetic, Geometry, Music, Astronomy) as seven GDX_PSY_VARIABLE rows
   (VARIABLE_TYPE='METAPHYSICS', today ids 23-29). Until now all seven were
   linked to the other interpretive bridges only in bulk -- one mapping row
   covering the whole OT-7 construct, never one row per individual art --
   because no source backs a distinct correspondence per lens (see
   OT7_Instrumento_Metafisico.md Sec.4: "giving each lens a different
   septenary level would be an invention unsupported by the sources").

   Design decision (per project discussion): GDX_LIBERAL_ART_MAP is NOT a
   plain 7-row catalog -- it is shaped exactly like the other association
   ("_MAP") tables in this folder's family, carrying its own instrument/
   variable link, recorded behavior, justification, confidence level and
   confirmation fields. This is the table where a philosopher, via a future
   skill sibling to GDX_SKILL_ASSOCIATE_CONSTRUCT_DIMENSIOS, registers what
   each individual art (Grammar, Logic, ...) corresponds to. Its own
   surrogate key (ID_MAPPING) is then the thing the other four bridges
   reference, via a new nullable ID_LIBERAL_ART FK, to scope one of THEIR
   rows to one specific art instead of to the OT-7 construct as a whole.

   RECORDED_BEHAVIOR / CORRESPONDENCE_JUSTIFICATION / ID_INSTRUMENT /
   ID_VARIABLE are all NULLABLE here -- same reasoning as GDX_TA_WAY_SEPT_MAP's
   own extension (metaphysical_variable_way_map_firebird25.sql): the seven
   base taxonomy rows (just "Grammar is a Trivium art, order 1", etc.) carry
   no instrument/variable/behavior yet, and making these NOT NULL would force
   fabricating placeholder text. NULL means "pure classical taxonomy, no
   concrete correspondence recorded yet".

   Scope of the ID_LIBERAL_ART extension below: the four _MAP tables that
   belong to this project's philosophical/esoteric bridge family (Septenary
   Constitution, Kundalini Chakras, Five Ways, Virtology). GDX_PH_EVENT_VAR_MAP
   (15.environmental.anomalous.phenomena) is a different, unrelated domain and
   is deliberately NOT touched by this script.

   This script only creates/alters tables/sequences/triggers/indexes, plus
   the one factual DML block seeding the 7-row classical taxonomy (Trivium/
   Quadrivium membership and order are historical fact, not an interpretive
   claim -- no CONFIDENCE_LEVEL judgment is being made by inserting them).
   ============================================================================ */


/* ----------------------------------------------------------------------------
   GDX_LIBERAL_ART_MAP  (short code: LAM)
   ---------------------------------------------------------------------------- */
CREATE TABLE GDX_LIBERAL_ART_MAP (
  ID_MAPPING BIGINT NOT NULL,
  GROUP_NAME VARCHAR(20) NOT NULL,
  ORDER_NUM SMALLINT NOT NULL,
  NAME VARCHAR(40) NOT NULL,
  ID_INSTRUMENT BIGINT,
  INSTRUMENT_LABEL VARCHAR(160),
  ID_VARIABLE BIGINT,
  VARIABLE_LABEL VARCHAR(150),
  RECORDED_BEHAVIOR BLOB SUB_TYPE TEXT,
  CORRESPONDENCE_JUSTIFICATION BLOB SUB_TYPE TEXT,
  CONFIDENCE_LEVEL VARCHAR(20) DEFAULT 'SPECULATIVE' NOT NULL,
  NUMBER_CONFIRMATIONS INTEGER DEFAULT 0 NOT NULL,
  CONFIRMATION_BY VARCHAR(160),
  NAME_INSTITUTION VARCHAR(160),
  CONSTRAINT PK_GDX_LAM PRIMARY KEY (ID_MAPPING),
  CONSTRAINT FK_GDX_LAM_INSTRUMENT FOREIGN KEY (ID_INSTRUMENT)
    REFERENCES GDX_PSY_INSTRUMENT(ID_INSTRUMENT),
  CONSTRAINT FK_GDX_LAM_VARIABLE FOREIGN KEY (ID_VARIABLE)
    REFERENCES GDX_PSY_VARIABLE(ID_VARIABLE),
  CONSTRAINT UQ_GDX_LAM_ORDER_VAR UNIQUE (ORDER_NUM, VARIABLE_LABEL),
  CONSTRAINT CK_GDX_LAM_GROUP CHECK (GROUP_NAME IN ('TRIVIUM','QUADRIVIUM')),
  CONSTRAINT CK_GDX_LAM_ORDER CHECK (ORDER_NUM BETWEEN 1 AND 7),
  CONSTRAINT CK_GDX_LAM_CONF CHECK (CONFIDENCE_LEVEL IN ('HIGH','MEDIUM','LOW','SPECULATIVE'))
);

CREATE INDEX IX_GDX_LAM_INSTRUMENT ON GDX_LIBERAL_ART_MAP(ID_INSTRUMENT);
CREATE INDEX IX_GDX_LAM_VARIABLE ON GDX_LIBERAL_ART_MAP(ID_VARIABLE);

/* Firebird 2.5: generator and trigger for the surrogate key. */
CREATE SEQUENCE SEQ_GDX_LAM;

COMMIT;

SET TERM ^ ;

CREATE TRIGGER BI_GDX_LAM FOR GDX_LIBERAL_ART_MAP ACTIVE BEFORE INSERT POSITION 0 AS
BEGIN
  IF (NEW.ID_MAPPING IS NULL) THEN
    NEW.ID_MAPPING = NEXT VALUE FOR SEQ_GDX_LAM;
END^

SET TERM ; ^

COMMIT;

/* ============================================================================
   DML - the 7-row classical taxonomy (Trivium/Quadrivium, order 1-7).
   Factual/historical, not an interpretive correspondence -- ID_INSTRUMENT,
   ID_VARIABLE, RECORDED_BEHAVIOR and CORRESPONDENCE_JUSTIFICATION are left
   NULL on purpose (no concrete instrument/variable correspondence recorded
   yet; that is a separate, later step, done one art at a time with a real
   justification, never invented here).
   ============================================================================ */
INSERT INTO GDX_LIBERAL_ART_MAP (GROUP_NAME, ORDER_NUM, NAME) VALUES ('TRIVIUM', 1, 'Grammar');
INSERT INTO GDX_LIBERAL_ART_MAP (GROUP_NAME, ORDER_NUM, NAME) VALUES ('TRIVIUM', 2, 'Logic');
INSERT INTO GDX_LIBERAL_ART_MAP (GROUP_NAME, ORDER_NUM, NAME) VALUES ('TRIVIUM', 3, 'Rhetoric');
INSERT INTO GDX_LIBERAL_ART_MAP (GROUP_NAME, ORDER_NUM, NAME) VALUES ('QUADRIVIUM', 4, 'Arithmetic');
INSERT INTO GDX_LIBERAL_ART_MAP (GROUP_NAME, ORDER_NUM, NAME) VALUES ('QUADRIVIUM', 5, 'Geometry');
INSERT INTO GDX_LIBERAL_ART_MAP (GROUP_NAME, ORDER_NUM, NAME) VALUES ('QUADRIVIUM', 6, 'Music');
INSERT INTO GDX_LIBERAL_ART_MAP (GROUP_NAME, ORDER_NUM, NAME) VALUES ('QUADRIVIUM', 7, 'Astronomy');

COMMIT;

/* ============================================================================
   Extension of the four existing philosophical/esoteric bridge _MAP tables:
   each gets a new, NULLABLE ID_LIBERAL_ART FK into GDX_LIBERAL_ART_MAP, so a
   row in any of them can optionally be scoped to one specific liberal art
   instead of to a variable/construct as a whole. Existing rows are untouched
   (ID_LIBERAL_ART stays NULL on all of them -- no existing semantics change).

   GDX_PH_EVENT_VAR_MAP (15.environmental.anomalous.phenomena) is deliberately
   excluded -- unrelated domain, not part of this bridge family.
   ============================================================================ */

/* 1) GDX_PSY_SEPT_LEVEL_PSY_MAP (3.septenary.constitution) */
ALTER TABLE GDX_PSY_SEPT_LEVEL_PSY_MAP
  ADD ID_LIBERAL_ART BIGINT;

COMMIT;

ALTER TABLE GDX_PSY_SEPT_LEVEL_PSY_MAP
  ADD CONSTRAINT FK_GDX_PSY_SLPM_LIBART FOREIGN KEY (ID_LIBERAL_ART)
    REFERENCES GDX_LIBERAL_ART_MAP(ID_MAPPING);

COMMIT;

CREATE INDEX IX_GDX_PSY_SLPM_LIBART ON GDX_PSY_SEPT_LEVEL_PSY_MAP(ID_LIBERAL_ART);

COMMIT;

/* 2) GDX_PSY_CHAKRA_VAR_MAP (14.metaphysical.measuring.instrument) */
ALTER TABLE GDX_PSY_CHAKRA_VAR_MAP
  ADD ID_LIBERAL_ART BIGINT;

COMMIT;

ALTER TABLE GDX_PSY_CHAKRA_VAR_MAP
  ADD CONSTRAINT FK_GDX_PSY_CHAKRA_VM_LIBART FOREIGN KEY (ID_LIBERAL_ART)
    REFERENCES GDX_LIBERAL_ART_MAP(ID_MAPPING);

COMMIT;

CREATE INDEX IX_GDX_PSY_CHAKRA_VM_LIBART ON GDX_PSY_CHAKRA_VAR_MAP(ID_LIBERAL_ART);

COMMIT;

/* 3) GDX_TA_WAY_SEPT_MAP (5.five.ways.tomas.aquino) */
ALTER TABLE GDX_TA_WAY_SEPT_MAP
  ADD ID_LIBERAL_ART BIGINT;

COMMIT;

ALTER TABLE GDX_TA_WAY_SEPT_MAP
  ADD CONSTRAINT FK_GDX_TA_WSM_LIBART FOREIGN KEY (ID_LIBERAL_ART)
    REFERENCES GDX_LIBERAL_ART_MAP(ID_MAPPING);

COMMIT;

CREATE INDEX IX_GDX_TA_WSM_LIBART ON GDX_TA_WAY_SEPT_MAP(ID_LIBERAL_ART);

COMMIT;

/* 4) GDX_VT_VARIABLE_VIRTUE_MAP (12.gdx.virtology) */
ALTER TABLE GDX_VT_VARIABLE_VIRTUE_MAP
  ADD ID_LIBERAL_ART BIGINT;

COMMIT;

ALTER TABLE GDX_VT_VARIABLE_VIRTUE_MAP
  ADD CONSTRAINT FK_GDX_VT_VVM_LIBART FOREIGN KEY (ID_LIBERAL_ART)
    REFERENCES GDX_LIBERAL_ART_MAP(ID_MAPPING);

COMMIT;

CREATE INDEX IX_GDX_VT_VVM_LIBART ON GDX_VT_VARIABLE_VIRTUE_MAP(ID_LIBERAL_ART);

COMMIT;
