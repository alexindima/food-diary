using Asp.Versioning;
using FoodDiary.Presentation.Api.Extensions;
using FoodDiary.Presentation.Api.Responses;
using FoodDiary.Presentation.Api.Services;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Infrastructure;
using Microsoft.AspNetCore.SignalR;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Options;

namespace FoodDiary.Presentation.Api.Tests;

[ExcludeFromCodeCoverage]
public sealed class PresentationServiceCollectionExtensionsTests {
    [Fact]
    public void AddPresentationApi_RegistersPresentationServices() {
        var services = new ServiceCollection();

        services.AddLogging();
        services.AddPresentationApi();
        using ServiceProvider provider = services.BuildServiceProvider();

        IUserIdProvider userIdProvider = provider.GetRequiredService<IUserIdProvider>();

        Assert.IsType<UserIdProvider>(userIdProvider);
        Assert.Contains(services, descriptor => descriptor.ServiceType == typeof(IActionDescriptorCollectionProvider));
    }

    [Fact]
    public void AddPresentationApi_UsesUrlSegmentAsTheOnlyApiVersionReader() {
        var services = new ServiceCollection();

        services.AddLogging();
        services.AddPresentationApi();
        using ServiceProvider provider = services.BuildServiceProvider();

        ApiVersioningOptions options = provider.GetRequiredService<IOptions<ApiVersioningOptions>>().Value;

        Assert.Multiple(
            () => Assert.IsType<UrlSegmentApiVersionReader>(options.ApiVersionReader),
            () => Assert.False(options.AssumeDefaultVersionWhenUnspecified),
            () => Assert.True(options.ReportApiVersions),
            () => Assert.Equal(new ApiVersion(1, 0), options.DefaultApiVersion));
    }

    [Fact]
    public void AddPresentationApi_ConfiguresInvalidModelStateFactory_ToReturnApiErrorResponse() {
        var services = new ServiceCollection();

        services.AddLogging();
        services.AddOptions();
        services.AddPresentationApi();
        using ServiceProvider provider = services.BuildServiceProvider();

        ApiBehaviorOptions apiBehaviorOptions = provider.GetRequiredService<IOptions<ApiBehaviorOptions>>().Value;
        var httpContext = new DefaultHttpContext {
            RequestServices = provider,
            TraceIdentifier = "trace-123",
        };

        var actionContext = new ActionContext {
            HttpContext = httpContext,
        };
        actionContext.ModelState.AddModelError("email", "Email is required.");

        IActionResult result = apiBehaviorOptions.InvalidModelStateResponseFactory(actionContext);

        BadRequestObjectResult badRequest = Assert.IsType<BadRequestObjectResult>(result);
        ApiErrorHttpResponse response = Assert.IsType<ApiErrorHttpResponse>(badRequest.Value);
        Assert.Equal("Validation.Invalid", response.Error);
        Assert.Equal("One or more validation errors occurred.", response.Message);
        Assert.Equal("trace-123", response.TraceId);
        Assert.NotNull(response.Errors);
        Assert.True(response.Errors.TryGetValue("email", out string[]? errors));
        Assert.Equal(["Email is required."], errors);
    }

    [Fact]
    public void AddPresentationApi_InvalidModelStateFactory_NormalizesEmptyKeysAndMessages() {
        ApiBehaviorOptions options = ResolveApiBehaviorOptions(out ServiceProvider provider);
        using (provider) {
            var actionContext = new ActionContext {
                HttpContext = new DefaultHttpContext {
                    RequestServices = provider,
                    TraceIdentifier = "trace-empty-key",
                },
            };
            actionContext.ModelState.AddModelError(string.Empty, string.Empty);

            IActionResult result = options.InvalidModelStateResponseFactory(actionContext);

            BadRequestObjectResult badRequest = Assert.IsType<BadRequestObjectResult>(result);
            ApiErrorHttpResponse response = Assert.IsType<ApiErrorHttpResponse>(badRequest.Value);
            Assert.NotNull(response.Errors);
            Assert.Equal(["The value is invalid."], response.Errors["request"]);
        }
    }

    [Fact]
    public void AddPresentationApi_MergesBodyAndParameterErrorsForTheSameWireKey() {
        ApiBehaviorOptions options = ResolveApiBehaviorOptions(out ServiceProvider provider);
        using (provider) {
            var context = new ActionContext { HttpContext = new DefaultHttpContext { RequestServices = provider } };
            context.ModelState.AddModelError(string.Empty, "A request body is required.");
            context.ModelState.AddModelError("request", "The request field is required.");
            context.ModelState.AddModelError("Language", "Unsupported language.");

            BadRequestObjectResult result = Assert.IsType<BadRequestObjectResult>(options.InvalidModelStateResponseFactory(context));
            ApiErrorHttpResponse response = Assert.IsType<ApiErrorHttpResponse>(result.Value);
            Assert.Equal("Validation.Invalid", response.Error);
            Assert.NotNull(response.Errors);
            Assert.Equal(["A request body is required.", "The request field is required."], response.Errors["request"]);
            Assert.Equal(["Unsupported language."], response.Errors["language"]);
        }
    }

    [Fact]
    public void AddPresentationApi_InvalidModelStateFactory_WithNoErrors_OmitsErrorDetails() {
        ApiBehaviorOptions options = ResolveApiBehaviorOptions(out ServiceProvider provider);
        using (provider) {
            var actionContext = new ActionContext {
                HttpContext = new DefaultHttpContext {
                    RequestServices = provider,
                    TraceIdentifier = "trace-no-errors",
                },
            };

            IActionResult result = options.InvalidModelStateResponseFactory(actionContext);

            BadRequestObjectResult badRequest = Assert.IsType<BadRequestObjectResult>(result);
            ApiErrorHttpResponse response = Assert.IsType<ApiErrorHttpResponse>(badRequest.Value);
            Assert.Null(response.Errors);
        }
    }

    [Fact]
    public void MapPresentationApi_ReturnsTheApplicationForComposition() {
        WebApplicationBuilder builder = WebApplication.CreateBuilder(new WebApplicationOptions {
            EnvironmentName = Environments.Development,
        });
        builder.Services.AddPresentationApi();

        WebApplication app = builder.Build();

        WebApplication mapped = app.MapPresentationApi();

        Assert.Same(app, mapped);
    }

    private static ApiBehaviorOptions ResolveApiBehaviorOptions(out ServiceProvider provider) {
        var services = new ServiceCollection();
        services.AddLogging();
        services.AddPresentationApi();
        provider = services.BuildServiceProvider();
        return provider.GetRequiredService<IOptions<ApiBehaviorOptions>>().Value;
    }
}
