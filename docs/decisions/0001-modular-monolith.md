# 0001 Modular monolith and isolated workers

Status: Accepted

## Context

The product needs coherent permissions, document versions and legal work across multiple interfaces.
A self-hosted firm should operate a small understood system. Early microservices would distribute
transactions, identity and recovery before there is evidence that separate scaling or release
ownership justifies them.

## Decision

Keep business modules in one backend package. Compose API and worker entry points separately when
implemented. Use PostgreSQL for application state and transactional work scheduling, with a separate
original/artifact blob interface. Binary document processing and executable third-party tools have
explicit isolation boundaries.

Commands are shared across API and worker entry points. Modules own their data and export
operations; they do not mutate another module's tables. A future service extraction preserves the
operation contract rather than exporting database models.

## Alternatives and consequences

An OpenContracts foundation remains an experiment. Adopting it requires one identity and
authorization system; a separate facade with duplicate policies is insufficient. Several complete
legal applications will not be composed into a product by routing between their independent
dashboards.

## Verification

Enforce import boundaries now. Before persistence is accepted, test atomic command and outbox
creation, concurrent edits, revoked workers and recovery against the real database. Service
extraction needs measured isolation or ownership evidence.
