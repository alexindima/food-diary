using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Mediator;
using FoodDiary.Application.Runtime.Common.Services;

namespace FoodDiary.Application.Runtime.Common.Behaviors;

internal sealed class CommandTransactionBehavior<TRequest, TResponse>(
    IUnitOfWork unitOfWork,
    IPostCommitActionQueue postCommitActionQueue,
    IAtomicCommandExecutor? atomicCommandExecutor = null,
    CommandExecutionScope? executionScope = null)
    : IPipelineBehavior<TRequest, TResponse>
    where TRequest : ITransactionalCommand {
    private readonly CommandExecutionScope _executionScope = executionScope ?? new CommandExecutionScope();

    public async Task<TResponse> Handle(
        TRequest request,
        RequestHandlerDelegate<TResponse> next,
        CancellationToken cancellationToken) {
        using CommandExecutionScope.Lease scope = _executionScope.Enter();
        AtomicOperation? identity = (request as IReplayableCommand)?.Operation;
        bool atomic = request is IAtomicCommand || identity is not null;
        if (!scope.IsOutermost) {
            if (atomic) {
                _executionScope.MarkNestedFailure();
                throw new InvalidOperationException("An atomic command must own the outer command boundary.");
            }
            try {
                TResponse nestedResponse = await next(cancellationToken);
                if (nestedResponse is Result { IsFailure: true }) {
                    _executionScope.MarkNestedFailure();
                }
                return nestedResponse;
            } catch {
                _executionScope.MarkNestedFailure();
                throw;
            }
        }
        try {
            TResponse response;
            if (atomic) {
                IAtomicCommandExecutor executor = atomicCommandExecutor ?? throw new InvalidOperationException("Atomic commands require a persistence executor.");
                if (identity is not null && request is IUserRequest userRequest
                    && identity.UserId != userRequest.UserId) {
                    throw new InvalidOperationException("The atomic operation must belong to the command's authenticated user.");
                }
                response = identity switch {
                    null when request is ISerializableAtomicCommand => await executor.ExecuteSerializableAsync(ExecuteHandlerAsync, cancellationToken),
                    null => await executor.ExecuteAsync(ExecuteHandlerAsync, cancellationToken),
                    _ when request is ISerializableReplayableCommand or ISerializableAtomicCommand => await executor.ExecuteSerializableAsync(identity, ExecuteHandlerAsync, cancellationToken),
                    _ => await executor.ExecuteAsync(identity, ExecuteHandlerAsync, cancellationToken),
                };
            } else {
                response = await ExecuteHandlerAsync(cancellationToken);
            }

            if (response is Result { IsFailure: true }) {
                unitOfWork.DiscardChanges();
                postCommitActionQueue.Discard();
                return response;
            }

            if (!atomic && unitOfWork.HasPendingChanges) {
                await unitOfWork.SaveChangesAsync(cancellationToken);
            }

            if (postCommitActionQueue.HasActions) {
                await postCommitActionQueue.FlushAsync(CancellationToken.None);
            }

            return response;
        } catch {
            unitOfWork.DiscardChanges();
            postCommitActionQueue.Discard();
            throw;
        }

        async Task<TResponse> ExecuteHandlerAsync(CancellationToken token) {
            _executionScope.ResetNestedFailures();
            TResponse result = await next(token);
            if (_executionScope.HasFailedNestedCommand && result is not Result { IsFailure: true }) {
                throw new InvalidOperationException("A failed nested command prevents committing the outer command.");
            }
            return result;
        }
    }
}
