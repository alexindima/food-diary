using System.Diagnostics;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Results;
using FoodDiary.Modules.Export.Application.Models;
using FoodDiary.Presentation.Api.Extensions;
using FoodDiary.Presentation.Api.Responses;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace FoodDiary.Presentation.Api.Tests;

[ExcludeFromCodeCoverage]
public sealed class ResultExtensionsTests {
    [Theory]
    [InlineData("Authentication.TelegramInvalidData", StatusCodes.Status400BadRequest)]
    [InlineData("Authentication.TelegramAuthExpired", StatusCodes.Status401Unauthorized)]
    [InlineData("Authentication.TelegramNotLinked", StatusCodes.Status404NotFound)]
    [InlineData("Authentication.TelegramAlreadyLinked", StatusCodes.Status409Conflict)]
    [InlineData("Authentication.AdminSsoForbidden", StatusCodes.Status403Forbidden)]
    [InlineData("Authentication.AdminSsoInvalidCode", StatusCodes.Status401Unauthorized)]
    [InlineData("Authentication.InvalidCredentials", StatusCodes.Status401Unauthorized)]
    [InlineData("Ai.Forbidden", StatusCodes.Status403Forbidden)]
    [InlineData("Validation.Conflict", StatusCodes.Status409Conflict)]
    [InlineData("Validation.Invalid", StatusCodes.Status400BadRequest)]
    [InlineData("Product.NotAccessible", StatusCodes.Status404NotFound)]
    [InlineData("Recipe.AlreadyExists", StatusCodes.Status409Conflict)]
    [InlineData("User.NotFound", StatusCodes.Status404NotFound)]
    [InlineData("Ai.QuotaExceeded", StatusCodes.Status429TooManyRequests)]
    [InlineData("Ai.OpenAiFailed", StatusCodes.Status502BadGateway)]
    [InlineData("Ai.InvalidResponse", StatusCodes.Status502BadGateway)]
    [InlineData("Image.Forbidden", StatusCodes.Status403Forbidden)]
    [InlineData("Image.InUse", StatusCodes.Status409Conflict)]
    [InlineData("Image.StorageError", StatusCodes.Status502BadGateway)]
    [InlineData("Unhandled.Custom", StatusCodes.Status500InternalServerError)]
    public void ToActionResult_FailedResult_MapsExpectedStatusCode(string errorCode, int expectedStatusCode) {
        var result = Result.Failure(CreateError(errorCode, "Failure"));

        IActionResult actionResult = result.ToActionResult();

        ObjectResult objectResult = Assert.IsType<ObjectResult>(actionResult);
        ApiErrorHttpResponse response = Assert.IsType<ApiErrorHttpResponse>(objectResult.Value);
        Assert.Equal(expectedStatusCode, objectResult.StatusCode);
        Assert.Equal(errorCode, response.Error);
    }

    [Fact]
    public void ToActionResult_SuccessfulResult_ReturnsOk() {
        var result = Result.Success();

        IActionResult actionResult = result.ToActionResult();

        Assert.IsType<OkResult>(actionResult);
    }

    [Fact]
    public void ToOkActionResult_FailedGenericResult_ReturnsStandardApiErrorResponse() {
        var result = Result.Failure<string>(CreateError("Image.StorageError", "Storage failed"));
        TestController controller = CreateController("trace-ok-failure");

        IActionResult actionResult = result.ToOkActionResult(controller);

        ObjectResult objectResult = Assert.IsType<ObjectResult>(actionResult);
        ApiErrorHttpResponse response = Assert.IsType<ApiErrorHttpResponse>(objectResult.Value);
        Assert.Equal(StatusCodes.Status502BadGateway, objectResult.StatusCode);
        Assert.Equal("Image.StorageError", response.Error);
        Assert.Equal("trace-ok-failure", response.TraceId);
    }

    [Fact]
    public void ToActionResult_SuccessfulGenericResult_ReturnsOkObjectResult() {
        var result = Result.Success("value");

        IActionResult actionResult = result.ToActionResult();

        OkObjectResult okResult = Assert.IsType<OkObjectResult>(actionResult);
        Assert.Equal("value", okResult.Value);
    }

    [Theory]
    [InlineData("Authentication.InvalidToken", StatusCodes.Status401Unauthorized)]
    [InlineData("Validation.Invalid", StatusCodes.Status400BadRequest)]
    [InlineData("Validation.Conflict", StatusCodes.Status409Conflict)]
    [InlineData("User.NotFound", StatusCodes.Status404NotFound)]
    [InlineData("Product.NotAccessible", StatusCodes.Status404NotFound)]
    [InlineData("Product.AlreadyExists", StatusCodes.Status409Conflict)]
    [InlineData("Ai.QuotaExceeded", StatusCodes.Status429TooManyRequests)]
    [InlineData("Something.Unmapped", StatusCodes.Status500InternalServerError)]
    public void ToActionResult_FailedGenericResult_ReturnsStandardError(string errorCode, int expectedStatusCode) {
        var result = Result.Failure<string>(CreateError(errorCode, "Failure"));

        IActionResult actionResult = result.ToActionResult();

        ObjectResult errorResult = Assert.IsType<ObjectResult>(actionResult);
        ApiErrorHttpResponse response = Assert.IsType<ApiErrorHttpResponse>(errorResult.Value);
        string expectedMessage = expectedStatusCode == StatusCodes.Status500InternalServerError
            ? "An unexpected error occurred."
            : "Failure";
        Assert.Multiple(
            () => Assert.Equal(expectedStatusCode, errorResult.StatusCode),
            () => Assert.Equal(errorCode, response.Error),
            () => Assert.Equal(expectedMessage, response.Message),
            () => Assert.Null(response.Errors));
    }

    [Fact]
    public void ToActionResult_FailedGenericResult_UsesCurrentActivityTraceId() {
        using var activity = new Activity("result-extension-test");
        activity.Start();
        var result = Result.Failure<string>(CreateError("Validation.Invalid", "Invalid field."));

        ObjectResult errorResult = Assert.IsType<ObjectResult>(result.ToActionResult());

        ApiErrorHttpResponse response = Assert.IsType<ApiErrorHttpResponse>(errorResult.Value);
        Assert.Equal(activity.Id, response.TraceId);
    }

    [Fact]
    public void ToOkActionResult_WithoutMap_ReturnsSuccessfulValue() {
        var result = Result.Success("value");
        TestController controller = CreateController("trace-ok-value");

        IActionResult actionResult = result.ToOkActionResult(controller);

        Assert.Equal("value", Assert.IsType<OkObjectResult>(actionResult).Value);
    }

    [Fact]
    public void ToCreatedResult_FailedResult_UsesControllerTraceIdentifier() {
        var result = Result.Failure<string>(CreateError("Validation.Invalid", "Failure"));
        TestController controller = CreateController("trace-created-failure");

        IActionResult actionResult = result.ToCreatedResult(controller, static value => value);

        ObjectResult objectResult = Assert.IsType<ObjectResult>(actionResult);
        ApiErrorHttpResponse response = Assert.IsType<ApiErrorHttpResponse>(objectResult.Value);
        Assert.Multiple(
            () => Assert.Equal(StatusCodes.Status400BadRequest, objectResult.StatusCode),
            () => Assert.Equal("trace-created-failure", response.TraceId));
    }

    [Fact]
    public void ToOkActionResult_WithMap_MapsSuccessfulValue() {
        var result = Result.Success("value");
        TestController controller = CreateController("trace-success");

        IActionResult actionResult = result.ToOkActionResult(controller, value => value.ToUpperInvariant());

        OkObjectResult okResult = Assert.IsType<OkObjectResult>(actionResult);
        Assert.Equal("VALUE", okResult.Value);
    }

    [Fact]
    public void ToOptionalActionResult_NullMappedValue_ReturnsNoContent() {
        var result = Result.Success<string?>(value: null);
        TestController controller = CreateController("trace-optional-empty");

        IActionResult actionResult = result.ToOptionalActionResult(controller, static value => value);

        Assert.IsType<NoContentResult>(actionResult);
    }

    [Fact]
    public void ToOptionalActionResult_Value_ReturnsOk() {
        var result = Result.Success<string?>("value");
        TestController controller = CreateController("trace-optional-value");

        IActionResult actionResult = result.ToOptionalActionResult(controller, static value => value);

        Assert.Equal("value", Assert.IsType<OkObjectResult>(actionResult).Value);
    }

    [Fact]
    public void ToOptionalActionResult_Failure_ReturnsStandardErrorWithTraceIdentifier() {
        var result = Result.Failure<string?>(CreateError("Validation.Invalid", "Failure"));
        TestController controller = CreateController("trace-optional-failure");

        IActionResult actionResult = result.ToOptionalActionResult(controller, static value => value);

        ObjectResult objectResult = Assert.IsType<ObjectResult>(actionResult);
        ApiErrorHttpResponse response = Assert.IsType<ApiErrorHttpResponse>(objectResult.Value);
        Assert.Multiple(
            () => Assert.Equal(StatusCodes.Status400BadRequest, objectResult.StatusCode),
            () => Assert.Equal("trace-optional-failure", response.TraceId));
    }

    [Fact]
    public void ToAcceptedActionResult_WithMap_MapsSuccessfulValue() {
        var result = Result.Success("value");
        TestController controller = CreateController("trace-accepted-success");

        IActionResult actionResult = result.ToAcceptedActionResult(controller, value => value.ToUpperInvariant());

        AcceptedResult acceptedResult = Assert.IsType<AcceptedResult>(actionResult);
        Assert.Equal("VALUE", acceptedResult.Value);
    }

    [Fact]
    public void ToAcceptedActionResult_FailedResult_UsesControllerTraceIdentifier() {
        var result = Result.Failure<string>(CreateError("Validation.Invalid", "Failure"));
        TestController controller = CreateController("trace-accepted-failure");

        IActionResult actionResult = result.ToAcceptedActionResult(controller, value => value.ToUpperInvariant());

        ObjectResult objectResult = Assert.IsType<ObjectResult>(actionResult);
        ApiErrorHttpResponse response = Assert.IsType<ApiErrorHttpResponse>(objectResult.Value);
        Assert.Equal(StatusCodes.Status400BadRequest, objectResult.StatusCode);
        Assert.Equal("trace-accepted-failure", response.TraceId);
    }

    [Fact]
    public void ToFileActionResult_SuccessfulResult_ReturnsFileContentResult() {
        byte[] content = [1, 2, 3];
        var result = Result.Success(new FileExportResult(content, "text/csv", "export.csv"));
        TestController controller = CreateController("trace-file-success");

        IActionResult actionResult = result.ToFileActionResult(controller);

        FileContentResult fileResult = Assert.IsType<FileContentResult>(actionResult);
        Assert.Equal(content, fileResult.FileContents);
        Assert.Equal("text/csv", fileResult.ContentType);
        Assert.Equal("export.csv", fileResult.FileDownloadName);
    }

    [Fact]
    public void ToFileActionResult_FailedResult_UsesControllerTraceIdentifier() {
        var result = Result.Failure<FileExportResult>(CreateError("Validation.Invalid", "Failure"));
        TestController controller = CreateController("trace-file-failure");

        IActionResult actionResult = result.ToFileActionResult(controller);

        ObjectResult objectResult = Assert.IsType<ObjectResult>(actionResult);
        ApiErrorHttpResponse response = Assert.IsType<ApiErrorHttpResponse>(objectResult.Value);
        Assert.Equal(StatusCodes.Status400BadRequest, objectResult.StatusCode);
        Assert.Equal("trace-file-failure", response.TraceId);
    }

    [Fact]
    public void ToNoContentActionResult_SuccessfulResult_ReturnsNoContent() {
        var result = Result.Success();
        TestController controller = CreateController("trace-no-content");

        IActionResult actionResult = result.ToNoContentActionResult(controller);

        Assert.IsType<NoContentResult>(actionResult);
    }

    [Fact]
    public void ToNoContentActionResult_FailedResult_UsesControllerTraceIdentifier() {
        var result = Result.Failure(CreateError("Validation.Invalid", "Failure"));
        TestController controller = CreateController("trace-no-content-failure");

        IActionResult actionResult = result.ToNoContentActionResult(controller);

        ObjectResult objectResult = Assert.IsType<ObjectResult>(actionResult);
        ApiErrorHttpResponse response = Assert.IsType<ApiErrorHttpResponse>(objectResult.Value);
        Assert.Equal("trace-no-content-failure", response.TraceId);
    }

    [Fact]
    public void ToErrorActionResult_UsesExplicitStatusCode() {
        var error = new Error("Custom.Error", "Failure");

        IActionResult actionResult = error.ToErrorActionResult(StatusCodes.Status418ImATeapot);

        ObjectResult objectResult = Assert.IsType<ObjectResult>(actionResult);
        ApiErrorHttpResponse response = Assert.IsType<ApiErrorHttpResponse>(objectResult.Value);
        Assert.Equal(StatusCodes.Status418ImATeapot, objectResult.StatusCode);
        Assert.Equal("Custom.Error", response.Error);
    }

    [Fact]
    public void ToActionResult_ValidationError_MapsStructuredErrors() {
        var error = new Error(
            "Validation.Invalid",
            "Invalid email format",
            Kind: ErrorKindResolver.Resolve("Validation.Invalid"),
            Details: new Dictionary<string, string[]>(StringComparer.Ordinal) {
                ["Email"] = ["Invalid email format"],
            });
        var result = Result.Failure(error);

        IActionResult actionResult = result.ToActionResult();

        ObjectResult objectResult = Assert.IsType<ObjectResult>(actionResult);
        ApiErrorHttpResponse response = Assert.IsType<ApiErrorHttpResponse>(objectResult.Value);
        Assert.NotNull(response.Errors);
        Assert.True(response.Errors.TryGetValue("email", out string[]? errors));
        Assert.Equal(["Invalid email format"], errors);
    }

    [Theory]
    [InlineData(ErrorKind.Internal, "An unexpected error occurred.", StatusCodes.Status500InternalServerError)]
    [InlineData(ErrorKind.ExternalFailure, "A required dependency could not complete the request.", StatusCodes.Status502BadGateway)]
    public void ToActionResult_DiagnosticFailure_DoesNotExposeMessageOrDetails(
        ErrorKind kind,
        string expectedMessage,
        int expectedStatusCode) {
        const string sensitiveDiagnostic = "provider-key=secret-value; upstream body";
        var error = new Error(
            "Diagnostic.Failure",
            sensitiveDiagnostic,
            Kind: kind,
            Details: new Dictionary<string, string[]>(StringComparer.Ordinal) {
                ["provider"] = [sensitiveDiagnostic],
            });

        IActionResult actionResult = Result.Failure(error).ToActionResult();

        ObjectResult objectResult = Assert.IsType<ObjectResult>(actionResult);
        ApiErrorHttpResponse response = Assert.IsType<ApiErrorHttpResponse>(objectResult.Value);
        Assert.Multiple(
            () => Assert.Equal(expectedStatusCode, objectResult.StatusCode),
            () => Assert.Equal(expectedMessage, response.Message),
            () => Assert.Null(response.Errors),
            () => Assert.DoesNotContain("secret-value", response.ToString(), StringComparison.Ordinal));
    }

    [Fact]
    public void ToActionResult_UnmappedFailure_DoesNotExposeMessageOrDetails() {
        var error = new Error(
            "Unknown.ProviderFailure",
            "private upstream response",
            Details: new Dictionary<string, string[]>(StringComparer.Ordinal) {
                ["provider"] = ["private upstream response"],
            });

        IActionResult actionResult = Result.Failure(error).ToActionResult();

        ObjectResult objectResult = Assert.IsType<ObjectResult>(actionResult);
        ApiErrorHttpResponse response = Assert.IsType<ApiErrorHttpResponse>(objectResult.Value);
        Assert.Multiple(
            () => Assert.Equal(StatusCodes.Status500InternalServerError, objectResult.StatusCode),
            () => Assert.Equal("An unexpected error occurred.", response.Message),
            () => Assert.Null(response.Errors));
    }

    private static Error CreateError(string errorCode, string message) =>
        new(errorCode, message, Kind: ErrorKindResolver.Resolve(errorCode));

    private static TestController CreateController(string traceIdentifier) =>
        new() {
            ControllerContext = new ControllerContext {
                HttpContext = new DefaultHttpContext {
                    TraceIdentifier = traceIdentifier,
                },
            },
        };

    [ExcludeFromCodeCoverage]
    private sealed class TestController : ControllerBase;
}
