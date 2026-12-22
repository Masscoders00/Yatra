# YATRA --- Software Architecture Document

**Document status:** Consolidated architecture baseline\
**Version:** 1.0\
**Scope:** Product and technical architecture decisions from Phases
1--19\
**Product:** YATRA --- "Find your people. Explore together."\
**Initial market:** India\
**Initial pilot target:** Up to 1,000 registered users\
**Languages:** English and Hindi

------------------------------------------------------------------------

## 1. Executive Summary

YATRA is a curated group-travel platform that helps travellers discover
trips, apply to join, and form compatible groups. It is not a generic
travel-booking marketplace or an open social directory.

YATRA uses a **partner-led operating model**: approved travel companies
and organizers operate trips, while YATRA provides trip discovery,
applications, compatibility assistance, selection workflows, traveller
communication and supporting operational tools.

The platform is designed as a **modular monolith** for the initial
pilot. It uses a React web frontend, a Node.js/Express backend, Supabase
PostgreSQL as the primary database, Supabase Storage for files, Vercel
for the frontend and Render for the backend and background worker.

The architecture prioritizes:

-   Trust, transparency and controlled access.
-   Human decisions for final traveller selection.
-   PostgreSQL transactions for seat and reservation correctness.
-   Reliable asynchronous processing through a transactional outbox and
    persistent jobs.
-   Privacy-by-design and category-based data retention.
-   Low operational complexity for an initial pilot.
-   Clear extension points for future scale without prematurely
    introducing microservices or infrastructure.

This document records the current baseline. It is an architecture guide,
not a claim that all components have already been implemented.

## 2. Product Scope and Operating Model

### 2.1 Product promise

**Find your people. Explore together.**

YATRA enables people from different locations to discover curated group
trips and apply to join groups based on trip suitability and shared
preferences.

### 2.2 Business model

YATRA is a partner-led platform:

-   Verified travel partners or approved organizers operate trips.
-   Organizers are reviewed before receiving trip-creation privileges.
-   YATRA provides discovery, applications, compatibility assistance,
    selection and group coordination.
-   Payment is handled separately by the travel partner in the MVP.
-   YATRA does not provide online payment checkout in the initial
    release.

The product must clearly identify the responsible trip operator and
explain who handles payment, cancellations, refunds, travel execution
and on-trip support.

### 2.3 User roles

  -----------------------------------------------------------------------
  Role                                Main responsibilities
  ----------------------------------- -----------------------------------
  Traveller                           Maintain a profile, discover trips,
                                      apply, confirm a selected seat,
                                      communicate with the group and
                                      submit eligible reviews or reports.

  Organizer                           Manage approved trips, review
                                      applications, select travellers,
                                      manage itineraries and coordinate
                                      trip operations.

  Admin                               Manage platform configuration,
                                      organizer approval, access, policy
                                      settings and administrative
                                      interventions.

  Moderator                           Review reports and incidents,
                                      moderate content and manage
                                      assigned cases within restricted
                                      permissions.
  -----------------------------------------------------------------------

Roles must be enforced by backend authorization. A moderator must not
automatically inherit administrator permissions.

### 2.4 MVP exclusions

The initial release does not include:

-   Online payment processing or an internal wallet.
-   A separate native Android or iOS application.
-   WhatsApp or SMS notifications.
-   Live location tracking of travellers.
-   Fully automated traveller selection.
-   Microservices.
-   A promise of 24/7 YATRA emergency response.
-   A public, opaque reputation score used as the sole selection
    criterion.

## 3. Product and Functional Requirements

### 3.1 Trip discovery

Travellers can discover published trips using supported filters such as:

-   Destination and location.
-   Departure date or date range.
-   Budget range.
-   Trip category or interests.
-   Travel pace and accommodation preferences.
-   Availability and application status.

Only published trips should appear in public discovery. Private
applications, profile details and organizer-only information must never
leak through search responses.

Search is powered initially by PostgreSQL, suitable indexes and PostGIS
for geographic queries. Use pagination and validated filter parameters.

### 3.2 Organizer onboarding and trip publication

Organizers apply for approval. Admin reviewers verify the relevant
business or organizer information manually.

A trip follows a controlled publication workflow:

`Draft → Pending Approval → Published`

Additional trip lifecycle states are:

`Applications Closed → Selection → Confirmed → In Progress → Completed`

A trip may also be cancelled under the applicable cancellation policy.
"Full" should be derived from capacity and active reservations rather
than treated as an unrelated permanent lifecycle state.

Every transition must be validated against the current state, actor
permissions and business rules. Record transition history and
timestamps.

### 3.3 Applications

Applications use a hybrid model:

-   Prefilled information from the traveller profile.
-   Trip-specific questions.
-   Explicit confirmations and acknowledgements.
-   A snapshot of relevant submitted answers and policy versions.

Keep reusable profile data separate from trip-specific application
answers. Avoid silently changing a submitted application when a
traveller later edits their profile.

### 3.4 Compatibility-assisted selection

The compatibility engine evaluates eight factors:

1.  Budget compatibility.
2.  Shared interests.
3.  Travel pace.
4.  Accommodation preference.
5.  Language compatibility.
6.  Departure compatibility.
7.  Travel experience.
8.  Accessibility requirements voluntarily shared by the traveller.

The system provides explainable factor-level results such as Match,
Partial Match or Mismatch, with reasons. It does not make the final
selection decision.

Organizers make the final decision. Record the decision-maker, timestamp
and an appropriate reason or audit reference. Hard eligibility
requirements must be separated from preference compatibility.

Accessibility information is voluntary and restricted. It is used to
assess trip suitability and support reasonable arrangements; it must not
be used as a negative compatibility score or ranking factor.

### 3.5 Selection, seat holds and confirmation

The selected-traveller flow is:

1.  Organizer selects an applicant.
2.  The platform creates a temporary seat hold.
3.  The traveller receives an email with a confirmation deadline.
4.  The traveller confirms within **30 minutes**.
5.  The seat becomes confirmed.
6.  If the hold expires, the seat is released and the waitlist process
    may promote the next eligible traveller.

PostgreSQL is the authority for capacity, holds and reservations. A
delayed scheduler must not allow an expired hold to be confirmed: the
API must validate `hold_expires_at` against the current time during the
confirmation transaction.

Use database transactions, conditional updates and row-level locking
where appropriate to prevent overselling. Redis is not required for
correctness and is deferred.

### 3.6 Waitlist and group size

Waitlist promotion is automatic, subject to the configured eligibility
and ordering rules. The promotion operation must be atomic and
idempotent.

Trips support configurable minimum and maximum group sizes within
platform limits. Minimum group thresholds must be validated, and
organizers must be able to communicate the outcome if the minimum is not
met.

The exact waitlist ordering and minimum-group decision rules can be
finalized during implementation without changing the overall
architecture.

### 3.7 Cancellation policies

Cancellation policies are versioned. Store the relevant policy version
with the application or confirmation so the applicable terms can be
established later.

Distinguish:

-   Traveller withdrawal.
-   Organizer cancellation.
-   Platform/admin intervention.
-   Trip rescheduling.

Cancellation must update reservations, release seats where appropriate,
trigger waitlist processing and notify affected travellers. Because
payments are external in the MVP, the responsible partner's payment and
refund obligations must be disclosed and handled outside YATRA's payment
system.

### 3.8 Group communication

Provide basic trip-specific in-app group chat for confirmed travellers,
the responsible organizer and authorized moderators.

-   Persist messages in PostgreSQL.
-   Use WebSockets for two-way live chat.
-   Use REST for message history and normal operations.
-   Enforce membership and authorization on every connection and message
    operation.
-   Support reporting, moderation, rate limits and appropriate blocking
    controls.
-   Do not expose private chat or incident content to unrelated users.

### 3.9 Itinerary management

Organizers manage trip itineraries. Travellers can view the current
itinerary and receive notifications when important changes occur.

Keep itinerary history or versions so changes can be traced.
Collaborative editing is not required for the MVP.

### 3.10 Safety incidents and emergency information

Provide a confidential incident-reporting workflow with:

-   Incident category and severity.
-   Report description and relevant trip reference.
-   Restricted evidence attachments.
-   Case status, assignment and review history.
-   Moderator-only internal notes where authorized.
-   Escalation and audit history.

Emergency information includes organizer contacts, relevant local
emergency numbers and trip-specific instructions. Do not represent this
feature as a staffed 24/7 emergency-response service unless such
staffing is actually established.

### 3.11 Reviews

Allow mutual reviews after a completed trip, limited to eligible
verified participants. Enforce one eligible review per defined
reviewer/reviewee/trip relationship, provide reporting and moderation,
and avoid using a public reputation score as the sole selection
mechanism.

## 4. System Architecture

### 4.1 Architectural style

Use a **modular monolith**:

-   One backend application and primary codebase.
-   Clear internal domain modules and boundaries.
-   One primary PostgreSQL database.
-   A separately deployed background-worker process using the same
    application codebase and shared domain logic.
-   No microservices in the initial pilot.

Modules should communicate through explicit service interfaces and
domain events rather than arbitrary cross-module database access.

### 4.2 High-level deployment view

``` text
                    Travellers / Organizers / Admins
                                  |
                                  v
                      React + TypeScript Web App
                                  |
                              Vercel
                                  |
                         HTTPS REST / SSE
                         WebSocket connection
                                  |
                                  v
                    Node.js + Express API (Render)
                      |          |           |
                      |          |           +---- Maps provider adapter
                      |          |
                      |          +---------------- Email service
                      |
                      +-------------------------- Supabase PostgreSQL
                      |
                      +-------------------------- Supabase Storage

                    Render Background Worker
                         |          |
                         |          +------------- SMTP provider
                         |
                         +------------------------ Supabase PostgreSQL
```

The API and worker are separate Render services but share the backend
repository, configuration conventions, database and domain modules. The
worker must not expose public application endpoints unnecessarily.

### 4.3 Technology baseline

  -----------------------------------------------------------------------
  Layer                               Technology / decision
  ----------------------------------- -----------------------------------
  Frontend                            React, TypeScript, Vite, Tailwind
                                      CSS

  Frontend hosting                    Vercel

  Backend                             Node.js, Express

  Backend hosting                     Render

  Containerization                    Dockerfiles; remote builds, no
                                      local Docker Desktop requirement

  Database                            Supabase PostgreSQL

  Geospatial                          PostGIS

  File storage                        Supabase Storage, private buckets

  API style                           REST, versioned under `/api/v1`

  API contract                        OpenAPI

  Runtime validation                  Zod

  Frontend server state               TanStack Query

  Local UI state                      React state

  Authentication                      Server-managed sessions with secure
                                      cookies

  Session persistence                 PostgreSQL-backed session store
                                      initially

  Event processing                    PostgreSQL transactional outbox

  Background processing               Dedicated Render background worker

  Scheduling                          Persistent database-backed jobs

  Email composition/transport         Nodemailer with one SMTP provider

  Real-time                           SSE and WebSockets within the
                                      combined Express deployment

  Maps                                Provider adapter

  Cache / Redis                       Deferred

  Kafka                               Deferred
  -----------------------------------------------------------------------

### 4.4 Deployment environments

Use separate configuration and secrets for development, staging and
production. Avoid sharing production credentials with local development
or preview deployments.

At minimum, establish:

-   Development environment for implementation and integration.
-   Staging environment for end-to-end and release verification.
-   Production environment for the pilot.

A staging environment should use isolated data and credentials. Do not
copy real identity documents, incident reports or other sensitive
production data into development.

## 5. Backend Module Boundaries

Suggested modules:

  -----------------------------------------------------------------------
  Module                              Responsibility
  ----------------------------------- -----------------------------------
  `auth`                              Registration, login, logout,
                                      sessions and account recovery

  `users`                             User profiles and account status

  `organizers`                        Organizer applications,
                                      verification and permissions

  `trips`                             Trip creation, publication and
                                      lifecycle

  `discovery`                         Trip search, filtering and
                                      geographic queries

  `applications`                      Application submission and
                                      submitted-answer snapshots

  `compatibility`                     Explainable factor evaluations and
                                      rule versions

  `selection`                         Organizer decisions and selection
                                      audit

  `reservations`                      Holds, confirmation, capacity and
                                      seat release

  `waitlist`                          Eligibility and automatic promotion

  `cancellations`                     Versioned policies and cancellation
                                      workflows

  `chat`                              Trip-specific group messaging

  `itinerary`                         Organizer-managed itinerary and
                                      version history

  `incidents`                         Confidential incident reports and
                                      case workflow

  `moderation`                        Reports, assignments, actions and
                                      escalation

  `reviews`                           Eligible post-trip mutual reviews

  `notifications`                     Email templates, notification jobs
                                      and delivery status

  `email`                             Nodemailer and the configured SMTP
                                      provider

  `jobs`                              Persistent job execution, retries
                                      and scheduling

  `outbox`                            Transactional outbox event
                                      recording and dispatch

  `maps`                              Provider-independent geocoding,
                                      places and route interfaces

  `analytics`                         Funnel events and aggregate product
                                      metrics

  `privacy`                           Privacy preferences and user data
                                      access

  `consent`                           Consent records, policy versions
                                      and withdrawal

  `data-retention`                    Category-based retention policies
                                      and cleanup

  `account-deletion`                  Deletion request and execution
                                      workflow

  `data-export`                       Authenticated personal data exports

  `audit`                             Sensitive-operation audit records
  -----------------------------------------------------------------------

Keep business logic out of Express route handlers. Route handlers should
validate input, authorize the request, call domain services and return
standardized responses.

## 6. Data Architecture

### 6.1 Database principles

PostgreSQL is the single source of truth for transactional platform
data.

Use normalized relational tables for core entities and relationships.
Use JSONB only for genuinely flexible structures, such as trip-specific
questions and answers whose shape varies by trip.

Use migrations under version control. Every deployment must apply
compatible migrations in a controlled sequence.

### 6.2 Main entity groups

The following are conceptual entity groups, not a final physical schema.

**Identity and access** - users - user_profiles - roles - user_roles -
sessions - account_status_history - user_mfa_methods -
mfa_recovery_codes

**Organizers and verification** - organizer_profiles -
organizer_applications - verification_records - verification_reviews

**Trips and discovery** - trips - trip_destinations - trip_media -
trip_categories - trip_lifecycle_history - trip_capacity_settings -
trip_itinerary_versions

**Applications and selection** - applications - application_answers -
application_policy_snapshots - compatibility_rule_sets -
compatibility_evaluations - compatibility_factor_results -
selection_decisions

**Reservations and waitlist** - reservations - seat_holds -
waitlist_entries - reservation_events

**Communication and notifications** - chat_rooms - chat_members -
chat_messages - notification_jobs - notification_delivery_attempts -
notification_preferences - email_verification_tokens - scheduled_jobs

**Safety and moderation** - incident_reports - incident_evidence -
moderation_cases - moderation_case_assignments -
moderation_case_events - moderation_internal_notes - review_reports

**Reviews and analytics** - reviews - funnel_events - aggregate_metrics

**Privacy and governance** - consent_records - consent_policy_versions -
privacy_preferences - data_retention_policies - deletion_requests -
deletion_execution_logs - data_export_requests - data_export_files -
legal_holds

**Platform reliability** - outbox_events - job_attempts - audit_logs -
provider_webhook_events, if provider callbacks are used

### 6.3 Important database constraints

Use database constraints and indexes to enforce invariants wherever
practical:

-   Unique user email under the chosen normalization policy.
-   Unique active reservation/hold relationships as appropriate.
-   Unique idempotency keys for relevant operations.
-   Unique reminder key per trip, recipient and reminder type.
-   Unique provider event IDs for webhook deduplication.
-   Foreign keys for ownership and relationships.
-   Check constraints for valid capacities, timestamps and status
    combinations.
-   Indexes for trip discovery, application lookup, due jobs and pending
    outbox events.

Avoid relying exclusively on frontend validation.

### 6.4 Geographic data

Store coordinates using appropriate PostGIS types and spatial reference
conventions. Store structured location information such as city, state
and country alongside coordinates where useful.

Use UTC for stored timestamps and retain the relevant trip timezone for
display and scheduling. India is the initial market and INR is the
initial operating currency, but currency and location fields should be
explicit rather than embedded in free-form strings.

## 7. Reservation Correctness and Concurrency

Reservation correctness is a critical part of YATRA.

### 7.1 Source of truth

PostgreSQL owns:

-   Trip capacity.
-   Active seat holds.
-   Confirmed reservations.
-   Waitlist state.
-   Hold expiration timestamps.

Redis is deferred and must never be treated as the authority for
available seats.

### 7.2 Hold creation

Within a transaction:

1.  Lock or conditionally update the relevant trip capacity state.
2.  Verify that capacity is available.
3.  Create a hold with an expiration timestamp 30 minutes in the future.
4.  Record the selection/hold transition.
5.  Insert an outbox event.
6.  Commit.

If any step fails, the transaction must roll back.

### 7.3 Confirmation

When a traveller confirms:

-   Verify that the hold belongs to the authenticated traveller and
    correct trip.
-   Verify that the hold is still active using the database timestamp.
-   Atomically convert the hold into a confirmed reservation.
-   Record the transition and outbox event.
-   Reject confirmation after expiry, even if the expiration worker has
    not yet run.

### 7.4 Expiration and waitlist promotion

A persistent worker finds due holds and processes them idempotently.

-   Expire the hold.
-   Release capacity.
-   Select the next eligible waitlist entry under the configured policy.
-   Create a new temporary hold if capacity and eligibility permit.
-   Record events and notification work in the same transaction where
    applicable.

Test race conditions involving simultaneous confirmations, expiration
and promotion. A delayed worker must not cause overselling.

## 8. Event Processing and Background Jobs

### 8.1 Transactional outbox

Use a PostgreSQL transactional outbox instead of introducing Kafka for
the pilot.

A business transaction writes both its domain changes and an outbox
event in the same database transaction. A worker later dispatches
pending events.

This avoids the failure mode where a business operation commits but its
corresponding event is lost.

Outbox delivery is generally at-least-once. Consumers must be
idempotent; do not claim exactly-once delivery.

### 8.2 Job categories

The background worker handles:

-   Seat-hold expiration.
-   Waitlist promotion.
-   Email notifications.
-   Scheduled trip reminders.
-   Email verification delivery.
-   Data export generation.
-   Account deletion workflows.
-   Category-based retention jobs.
-   Retry and recovery tasks.
-   Outbox dispatch.

### 8.3 Job reliability

Persist job state in PostgreSQL. Suggested states:

`pending → processing → completed`

Failure handling may use:

`processing → retry_scheduled → processing`

After the configured retry limit:

`processing → dead_letter`

Each job should include an idempotency key, attempt count, next-run
time, creation time, completion time and sanitized error details.

Use exponential backoff with jitter. Ensure the worker can recover jobs
left in processing after a crash, using a lease or processing timeout.
Do not hold a database transaction open while making a slow external
network call.

### 8.4 Scheduler reliability

The scheduler must persist due work and recover after restarts. Do not
depend on an in-memory timer as the only record of a future reminder or
expiry.

Seat expiry is enforced by the API using the database timestamp,
independently of scheduler punctuality.

### 8.5 Future event broker

Kafka is deferred. The outbox event contract should make it possible to
introduce a broker later if event volume, consumer independence or
operational requirements justify it. Do not operate Kafka solely because
it appears in a typical large-scale architecture.

## 9. Notifications and Email

### 9.1 Channel

Email is the only notification channel in the MVP. WhatsApp, SMS and an
in-app notification centre are deferred.

### 9.2 Email architecture

Use Nodemailer with one transactional SMTP provider. Keep the provider
configuration behind an internal email service interface so a provider
can be replaced later without rewriting domain workflows.

Use reusable templates with:

-   HTML and plain-text versions.
-   English and Hindi content.
-   Escaped user-provided values.
-   Consistent sender identity.
-   Template versioning where useful.

Never expose SMTP credentials in frontend code or logs.

### 9.3 Email categories

Expected transactional email events include:

-   Account verification.
-   Email-change confirmation.
-   Application submission acknowledgement.
-   Selection decision.
-   Seat-hold deadline and confirmation.
-   Confirmed reservation.
-   Waitlist promotion.
-   Trip cancellation or rescheduling.
-   Important itinerary changes.
-   Upcoming trip reminders.
-   Relevant moderation or incident case updates.

### 9.4 Email verification

During registration, send a short-lived, single-use verification link.
Store a hash of the token rather than the raw token.

When a user changes their email address, confirm the new address before
replacing the verified account email. Rate-limit requests, invalidate
superseded tokens and avoid account-enumeration leaks.

### 9.5 Trip reminders

Schedule two reminders for confirmed travellers:

-   7 days before departure.
-   24 hours before departure.

Use the trip timezone to calculate the intended local schedule and store
execution timestamps in UTC. If the trip is rescheduled, cancel or
recompute pending reminders. If the trip is cancelled, cancel reminders.

Use a unique key such as trip + traveller + reminder type to prevent
duplicates.

### 9.6 Delivery tracking and recovery

Distinguish:

-   Queued.
-   Attempted.
-   Accepted by provider.
-   Delivered, if provider delivery events are available.
-   Bounced or rejected.
-   Failed or dead-lettered.

A provider accepting a message does not prove that the recipient opened
or even received it.

Implement retries, exponential backoff, maximum attempts, admin alerts
for critical failures and audited manual resend controls. A resend must
not repeat the underlying business operation.

## 10. API and Frontend Architecture

### 10.1 REST API

Use versioned routes under `/api/v1`. Define request and response
contracts in OpenAPI and validate runtime input with Zod.

Use a consistent response and error structure. Include pagination,
filtering, sorting and safe error messages. Use idempotency protections
for operations where duplicate requests could create business harm.

### 10.2 Frontend state

Use TanStack Query for server state such as trips, applications,
reservations and itinerary data. Use React state for local UI state. Do
not introduce Redux or another global state library without a
demonstrated need.

### 10.3 Real-time communication

The initial backend deployment combines REST, SSE and WebSockets within
the Express application:

  Mechanism    Use
  ------------ ----------------------------------------------
  REST         CRUD operations, commands and chat history
  SSE          One-way status or event updates where needed
  WebSockets   Two-way trip group chat

Keep real-time functionality in an isolated backend module. Authenticate
connections, authorize each room membership and handle reconnects.
Persist messages before acknowledging them as stored.

A combined deployment is operationally simpler but requires testing for
connection behavior during restarts and deployments.

## 11. Maps and Geospatial Integration

Use a provider adapter so the product is not tightly coupled to one maps
vendor.

Define internal interfaces for:

-   Address geocoding.
-   Nearby place search.
-   Route estimates.
-   Map display configuration.

Provider implementations may differ by capability. A map display
provider does not have to be the same provider used for routing or
places.

Store canonical coordinates and location metadata in PostgreSQL/PostGIS.
Keep provider API keys out of browser bundles unless a provider
explicitly requires a restricted public key. Apply domain/API
restrictions, usage monitoring and budget alerts.

Do not implement live traveller tracking in the MVP.

## 12. Authentication, Authorization and Security

### 12.1 Authentication

Use server-managed sessions with HttpOnly cookies.

Apply:

-   Secure cookies in production.
-   Appropriate SameSite settings.
-   CSRF protection for state-changing requests.
-   Session ID rotation after login and privilege changes.
-   Session revocation on logout, deactivation or security events.
-   Rate limits on login and recovery flows.
-   Secure password hashing using a suitable modern password-hashing
    algorithm.

Because Redis is deferred, use a PostgreSQL-backed session store
initially. Reassess performance and operational needs before adding
Redis.

### 12.2 Authorization

Enforce role, resource and field-level access in the backend.

Examples:

-   Organizers access only trips and applications they are authorized to
    manage.
-   Travellers access their own private application and account data.
-   Moderators access only assigned or authorized cases.
-   Verification documents and incident evidence have stricter
    permissions.
-   Admin actions are audited.
-   Private profile and accessibility data are not exposed in general
    discovery responses.

### 12.3 MFA

MFA is optional initially. Support an authenticator-based method and
recovery codes if enabled. Consider requiring MFA for administrator and
moderator accounts before broad production use.

### 12.4 File security

Use private Supabase Storage buckets for verification documents and
incident evidence. The backend authorizes access and issues short-lived
signed upload/download permissions.

Validate file size, extension and content type; use random object keys;
do not trust client filenames; scan files for malware where feasible.
Keep ownership and metadata in PostgreSQL. The service-role key must
remain server-side.

### 12.5 Audit logging

Record sensitive operations such as:

-   Authentication and account security changes.
-   Verification decisions.
-   Traveller selection decisions.
-   Incident access and moderation actions.
-   Permission changes.
-   Data exports and deletion execution.
-   Manual notification resend.

Audit logs should capture actor, action, resource, timestamp and
outcome. Do not log passwords, tokens, full identity documents, private
message contents or unnecessary sensitive data.

## 13. Privacy, Consent and Data Governance

### 13.1 Privacy centre

Provide an authenticated privacy centre with:

-   Terms and privacy-policy versions accepted.
-   Consent history and timestamps.
-   Optional profile visibility controls.
-   Accessibility-information controls.
-   Communication preferences.
-   Data export requests.
-   Account deletion requests.
-   Consent withdrawal where applicable.

Do not bundle optional consent with essential service terms. Backend
authorization and processing rules must enforce the user's choices.

### 13.2 Category-based retention

Use different retention rules for different categories, including:

-   Profile data.
-   Applications and reservations.
-   Verification documents.
-   Incident reports and evidence.
-   Chat messages.
-   Audit logs.
-   Analytics.
-   Export files.

Actual retention periods must be set after reviewing applicable legal,
contractual and operational requirements. Do not invent one universal
retention period.

### 13.3 Account deletion

Provide a controlled deletion workflow:

1.  Authenticate and verify the request.
2.  Record the deletion request.
3.  Mark the account deletion-pending and restrict new activity.
4.  Revoke active sessions.
5.  Check legal holds, active trips, disputes and retention obligations.
6.  Delete or anonymize eligible personal data and files.
7.  Record a minimal execution audit.
8.  Mark the request complete.

Deletion must consider database records, Storage objects, derived
exports, search indexes, analytics identifiers and backup expiry.
Backups may retain data until their defined expiry; restoration
procedures must reapply deletion records or otherwise prevent deleted
data from being reintroduced.

### 13.4 User data export

Allow authenticated users to request a basic export of eligible personal
data, profile information, their applications, trip history, reviews and
consent preferences.

Generate exports asynchronously. Store them privately and provide a
short-lived signed download link. Exclude other people's private
information, confidential moderator notes and protected documents that
the requester is not entitled to access. Expire export files according
to policy.

### 13.5 Legal and compliance review

The platform is initially India-focused. Before production launch,
review applicable Indian data-protection, consumer, intermediary,
electronic communications and contractual obligations with qualified
counsel. The architecture supports governance workflows but does not
itself establish legal compliance.

## 14. Analytics

Use funnel analytics to understand:

`Discovery → Trip View → Application Start → Application Submission → Selection → Confirmation → Completed Trip`

Keep analytics separate from transactional business records. Prefer
pseudonymous identifiers and aggregated reporting. Avoid collecting
sensitive profile, accessibility, identity-document or incident details
in analytics events.

## 15. Testing Strategy

Use layered testing:

-   Unit tests for domain rules and compatibility calculations.
-   Integration tests for PostgreSQL transactions and repository
    behavior.
-   API tests for authentication, validation and authorization.
-   Frontend component tests.
-   End-to-end tests for key traveller and organizer journeys.
-   Security and access-control tests.
-   Worker and scheduler tests.

Critical YATRA-specific scenarios include:

-   Two travellers competing for the final seat.
-   Confirmation racing against hold expiration.
-   Duplicate outbox delivery.
-   Worker restart while a job is processing.
-   Waitlist promotion after a seat is released.
-   Duplicate email attempts and manual resend.
-   Trip rescheduling and reminder recomputation.
-   Unauthorized access to applications, documents, chat and incident
    reports.
-   Account deletion with active reservations or legal holds.
-   Export excluding other users' private information.

Suggested tooling can include Vitest or Jest, Supertest, React Testing
Library and Playwright. Select and standardize the test stack during
implementation.

## 16. Monitoring, Backups and Disaster Recovery

### 16.1 Monitoring

Centralize structured logs and error reporting. Monitor:

-   API availability, latency and error rates.
-   Database health and connection usage.
-   Worker health and job backlog.
-   Oldest pending outbox event.
-   Failed and dead-letter jobs.
-   Hold-expiration processing delays.
-   Waitlist-promotion failures.
-   Email provider errors, bounces and retries.
-   WebSocket connection behavior.
-   Storage errors and usage.

Never include secrets or unnecessary personal data in logs.

### 16.2 Backups

Back up both PostgreSQL data and uploaded files. Use encrypted backups,
independent storage where practical, defined retention and restore
testing.

Do not assume a managed database free tier provides the required backup
guarantees. Confirm the selected Supabase plan's actual backup and
recovery features before launch. If they are insufficient, implement an
independent backup process or upgrade.

### 16.3 Disaster recovery

Define recovery time objective (RTO) and recovery point objective (RPO)
before production. Document database restoration, file recovery, secret
rotation, deployment rollback and worker recovery.

A process restart is not a disaster-recovery plan. Test restoration
periodically.

## 17. CI/CD and Release Management

Use GitHub Actions for:

-   Dependency installation and caching.
-   Formatting, linting and type checks.
-   Unit and integration tests.
-   Build verification.
-   Dependency and secret scanning.
-   Docker image build checks.
-   Deployment workflows.

Use separate secrets and environment configuration for staging and
production. Protect production deployments with appropriate approvals.

Database migrations must be backward-compatible where possible:

1.  Add compatible schema changes.
2.  Deploy code that supports the old and new forms.
3.  Backfill data if needed.
4.  Switch behavior.
5.  Remove obsolete schema only after the new version is stable.

Maintain a rollback plan for application deployments and a recovery plan
for irreversible data migrations.

## 18. Cost and Infrastructure Constraints

The pilot aims to keep operational complexity and cost low, but
reliability requirements take precedence for critical workflows.

Important constraints:

-   Render background workers require an appropriate paid service; a
    sleeping free web service is not a substitute.
-   A persistent worker is required for timely job execution.
-   Supabase database, storage, connection and backup limits depend on
    the selected plan.
-   Vercel and Render plan limits must be checked before launch.
-   SMTP provider sending limits, domain authentication and sender
    reputation must be reviewed.
-   Map provider usage can create variable costs; configure quotas and
    alerts.
-   Redis and Kafka are deferred, reducing initial infrastructure and
    maintenance.

Do not promise always-on real-time chat, emergency response or exact
deadline processing on infrastructure that can sleep or has unverified
limits.

## 19. Localization and India-First Design

Support English and Hindi from the beginning using translation keys
rather than hard-coded UI strings.

Use localized email templates and store the user's language preference.
Store timestamps in UTC and display them in the trip's timezone. Model
city, state, country, coordinates and currency as structured data. Use
INR as the initial operating currency while avoiding assumptions that
prevent future currency support.

## 20. Initial Delivery Plan

A suggested implementation sequence is:

### Stage 1 --- Foundation

-   Repository structure and environments.
-   React frontend and Express API.
-   Supabase PostgreSQL connection and migrations.
-   Authentication, sessions, roles and authorization.
-   OpenAPI and Zod conventions.
-   CI checks and basic monitoring.

### Stage 2 --- Core marketplace

-   Organizer onboarding and approval.
-   Trip creation and publication lifecycle.
-   Trip discovery and filters.
-   Traveller profiles.
-   Applications and trip-specific questions.

### Stage 3 --- Selection and reservations

-   Compatibility evaluations.
-   Organizer selection interface.
-   30-minute seat holds.
-   Atomic confirmation and capacity management.
-   Waitlist promotion and cancellation rules.

### Stage 4 --- Reliable operations

-   Transactional outbox.
-   Render background worker.
-   Persistent scheduling and retries.
-   SMTP email service and verification.
-   Trip reminders and delivery recovery.

### Stage 5 --- Trip execution

-   Itinerary management.
-   Group chat.
-   Incident reporting and moderation.
-   Emergency contact information.
-   Reviews.

### Stage 6 --- Governance and launch readiness

-   Privacy centre and consent records.
-   Data export and deletion.
-   Retention jobs.
-   Backup and restore testing.
-   Security and concurrency testing.
-   Staging pilot and operational runbooks.

This sequence is a recommended build order, not a claim that the work
has already been completed.

## 21. Decisions Intentionally Deferred

The architecture deliberately leaves some implementation details open so
they can be resolved with evidence during development:

-   Exact SMTP provider and sending plan.
-   Exact retention durations by data category.
-   Exact waitlist ordering and minimum-group decision policy.
-   Final database table definitions and indexes.
-   Final maps provider selection and per-capability pricing.
-   Exact monitoring and error-tracking vendors.
-   Final backup plan, RTO and RPO.
-   Exact reminder delivery cut-off behavior around trip rescheduling.
-   Whether and when Redis or Kafka becomes justified.
-   Whether a separate WebSocket deployment is needed as usage grows.

These are implementation decisions within the established architecture,
not reasons to delay the initial design.

## 22. Architecture Principles and Non-Negotiable Invariants

1.  PostgreSQL is the source of truth for reservations, seat holds and
    capacity.
2.  A seat cannot be confirmed after its hold has expired.
3.  Database transactions protect capacity and reservation changes.
4.  Outbox consumers and background jobs must be idempotent.
5.  Final traveller selection remains a human organizer decision.
6.  Compatibility results must be explainable.
7.  Accessibility information is voluntary, restricted and never a
    negative score.
8.  Private data is protected by backend authorization, not frontend
    visibility alone.
9.  Verification badges describe checks performed and do not guarantee
    safety.
10. Incident reporting is confidential and access-audited.
11. YATRA does not promise 24/7 emergency response without an actual
    staffed service.
12. Email provider acceptance is not equivalent to confirmed delivery or
    reading.
13. Account deactivation and permanent deletion are distinct workflows.
14. Data exports must not disclose another person's private information.
15. Redis, Kafka and microservices are not pilot prerequisites.
16. The system must not claim reliability that the selected hosting plan
    cannot provide.

------------------------------------------------------------------------

**End of document.**
