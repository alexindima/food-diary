using FluentValidation.TestHelper;
using FoodDiary.Modules.Identity.Application.Authentication.Commands.Register;

namespace FoodDiary.Modules.Identity.Application.Tests.Authentication;

[ExcludeFromCodeCoverage]
public class RegisterCommandValidatorTests {
    [Theory]
    [InlineData("", "Validation.Required")]
    [InlineData("not-email", "Validation.Invalid")]
    public async Task Register_WithInvalidEmail_HasError(string email, string expectedCode) {
        var validator = new RegisterCommandValidator();
        TestValidationResult<RegisterCommand> result = await validator.TestValidateAsync(new RegisterCommand(email, "password1", Language: null));
        result.ShouldHaveValidationErrorFor(c => c.Email).WithErrorCode(expectedCode);
    }

    [Theory]
    [InlineData("", "Validation.Required")]
    [InlineData("12345", "Validation.Invalid")]
    public async Task Register_WithInvalidPassword_HasError(string password, string expectedCode) {
        var validator = new RegisterCommandValidator();
        TestValidationResult<RegisterCommand> result = await validator.TestValidateAsync(new RegisterCommand("user@test.com", password, Language: null));
        result.ShouldHaveValidationErrorFor(c => c.Password).WithErrorCode(expectedCode);
    }

    [Fact]
    public async Task Register_WithValidData_NoErrors() {
        var validator = new RegisterCommandValidator();
        TestValidationResult<RegisterCommand> result = await validator.TestValidateAsync(new RegisterCommand("user@test.com", "password1", "en"));
        result.ShouldNotHaveAnyValidationErrors();
    }
}
