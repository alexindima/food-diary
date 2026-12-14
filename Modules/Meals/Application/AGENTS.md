# Meals Application

Own meal diary commands, queries, validation, mappings and orchestration. Keep
owner-only aggregate repository ports under `Application.Abstractions`; expose
foreign-module reads only through `Contracts`. Register handlers through
`AddMealsApplication`; complete runtime composition belongs to module Infrastructure.

CreateMealCommand, RepeatMealCommand, CorrectMealCommand and UpdateMealCommand are top-level IAtomicCommand requests. A new meal or a changed meal instant must commit together with a Gamification evaluation request. Route edits through MealDateChange.ApplyAsync. Compare instants even when their UTC dates match because the user calendar can cross midnight. Recognition creation invokes the local handler inside its existing serialized transaction; do not dispatch another top-level atomic command from that transaction.
