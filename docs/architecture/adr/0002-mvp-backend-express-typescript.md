# ADR-002: MVP backend is an Express + TypeScript modular monolith

Status: Accepted
Date: 6 December 2026

## Context
SSOT v2.1 Section 42 makes the MVP backend a modular monolith in one language and leaves the language open (the SSOT text calls this "ADR-001"; ADR-001 was used for the monorepo structure, so this decision is ADR-002). The product owner asked for two backends: a single-service backend in Django or Express ("up to you"), and the polyglot microservices from the plan.

## Decision
- MVP backend: **Express 5 + TypeScript** in `backend/monolith`, one module per bounded context, PostgreSQL with one schema per module, transactional outbox.
- Target architecture: **polyglot microservices** in `backend/microservices` (ASP.NET Core + YARP gateway, Spring Boot, Django, FastAPI, Node), built to the same OpenAPI contract and event names.
- Gateway: **YARP** (SSOT 44). Spring Cloud Gateway and Kong were considered; Kong may sit in front later for partner API management.

## Why Express over Django for the monolith
- The business rules (inspection completeness, job workflow) and domain types already existed in TypeScript in `frontend/figma` and are reused with the same tests.
- One language across frontend and MVP backend for a small team.

## Consequences
- Domain types and rules are currently **copied** into `backend/monolith/src/domain` and the frontend; move them to `packages/domain` to avoid drift.
- The Java port of the workflow (`inspection-service`) must be kept in step with the TypeScript version; both share the same test cases.
- Microservices are not the MVP runtime. Promote a module only when SSOT 109 criteria are met.
