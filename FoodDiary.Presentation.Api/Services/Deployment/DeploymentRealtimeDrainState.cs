namespace FoodDiary.Presentation.Api.Services.Deployment;

public sealed record DeploymentRealtimeDrainState(bool Draining, int ConnectionsRequested, int UnsupportedConnections);
