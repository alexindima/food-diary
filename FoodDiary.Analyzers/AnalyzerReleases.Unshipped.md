; Unshipped analyzer release

### New Rules

Rule ID | Category | Severity | Notes
--------|----------|----------|------
FD0001 | Style | Disabled | Require C# 14 extension blocks in migrated scopes
FD0002 | Style | Disabled | Require Async suffixes on asynchronous methods
FD0003 | Style | Disabled | Reject Async suffixes on synchronous methods
FD0004 | Style | Disabled | Require CancellationToken on asynchronous methods
FD0005 | Style | Disabled | Reject target-typed new in invocation arguments
FD0006 | Style | Disabled | Require TimeProvider instead of direct UtcNow access
FD0007 | Style | Disabled | Require coverage exclusion on test types
FD0008 | Style | Disabled | Require concrete classes to be closed for inheritance in governed scopes
FD0009 | Reliability | Disabled | Reject direct test connections to literal external hosts
FD0010 | Reliability | Disabled | Reject span overloads inside expression trees
FD0011 | Style | Disabled | Reject redundant empty record parameter lists
FD0012 | Style | Disabled | Reject private readonly fields that only store primary constructor parameters
FD0013 | Style | Disabled | Require camel case parameter names outside positional records
FD0014 | Style | Disabled | Require underscore camel case for private instance fields
FD0015 | Architecture | Disabled | Reject foreign EF writes and tracking acquisition, including method groups, in module adapters
FD0016 | Architecture | Disabled | Require exact reviewed source fingerprints for technical persistence APIs, context factories, tracker access, ADO, coordinated transactions and method groups
FD0017 | Style | Disabled | Require collection expressions for xUnit TheoryData<T> initializers
FD0018 | Architecture | Disabled | Reject EF writes, tracking, raw SQL and ADO capabilities in composed reads
FD0019 | Reliability | Disabled | Reject discarded FoodDiary Result values and awaitables in application code
FD0020 | Style | Disabled | Require using directives or aliases instead of namespace-qualified type references
FD0021 | Style | Disabled | Require C# 15 collection expressions for explicitly typed string sets constructed from an enumerable with an ordinal comparer
FD0022 | Style | Disabled | Keep empty dictionary collection expressions with arguments outside conditional branches and argument lists until Rider resolves them
FD0023 | Reliability | Disabled | Require an atomic or caller-owned transaction in handlers acquiring methods marked RequiresTransaction
FD0024 | Reliability | Disabled | Reject duplicate xUnit methods with identical attributes, parameters and bodies in one type declaration
FD0025 | Reliability | Disabled | Reject empty xUnit tests and bare Task.CompletedTask placeholders
FD0026 | Reliability | Disabled | Reject trivial xUnit assertions that compare only identical literals or the same local value
FD0027 | Reliability | Disabled | Require non-nullable BindRequired expected query parameters and forward them to POST/PUT/PATCH/DELETE writes and pair revision-bound PUT/DELETE routes
FD0028 | Reliability | Disabled | Cast AI usage token selectors to long before LINQ Sum or EF Core SumAsync
FD0029 | Reliability | Disabled | Require presence tracking for defaulted value-type fields in PATCH request records
FD0030 | Reliability | Disabled | Require row identity before Queryable.Skip and reject anonymous sort aliases named Id
FD0031 | Reliability | Disabled | Reject write capabilities injected into query handlers, including inherited and generic dependencies
FD0032 | Reliability | Disabled | Require an editor revision for commands replacing child collections, including Save and Replace operations
FD0033 | Reliability | Disabled | Reject grouping an unfiltered outbox history directly in dispatch processors
FD0034 | Reliability | Disabled | Restrict checkout replacement to the owning billing command
FD0035 | Reliability | Disabled | Reject billing gateway calls in billing transaction callbacks
FD0036 | Reliability | Disabled | Restrict renewal reservations and new recurring charges to the owning renewal command
FD0037 | Reliability | Disabled | Require bounded snapshot callbacks for composite recipe and meal plan reads
FD0038 | Reliability | Disabled | Reserve a billing account inside the serialized renewal transaction
FD0039 | Reliability | Disabled | Avoid acquiring a second connection inside a MailRelay reader
FD0040 | Reliability | Disabled | Require a read snapshot for multiple results in MailRelay page queries
FD0041 | Reliability | Disabled | Check task and invitation references and revalidate them before delivery
FD0042 | Reliability | Disabled | Require an explicit cover decision when replacing a product gallery
FD0043 | Reliability | Disabled | Confine draft edit tokens to recipe publication and update validation
FD0044 | Style | Disabled | Capitalize letters immediately after digits in property and local variable names
