using FluentValidation.TestHelper;
using FoodDiary.Modules.Users.Application.Commands.ChangePassword;
using FoodDiary.Modules.Users.Application.Commands.DeleteUser;
using FoodDiary.Modules.Users.Application.Commands.SetPassword;
using FoodDiary.Modules.Users.Application.Commands.UpdateDesiredWaist;
using FoodDiary.Modules.Users.Application.Commands.UpdateDesiredWeight;
using FoodDiary.Modules.Users.Application.Commands.UpdateGoals;
using FoodDiary.Modules.Users.Application.Commands.UpdateUser;
using FoodDiary.Modules.Users.Application.Commands.UpdateUserAppearance;
using FoodDiary.Modules.Users.Application.Queries.GetDesiredWaist;
using FoodDiary.Modules.Users.Application.Queries.GetDesiredWeight;
using FoodDiary.Modules.Users.Application.Queries.GetUserById;
using FoodDiary.Modules.Users.Application.Queries.GetUserGoals;

namespace FoodDiary.Modules.Users.Application.Tests;

[ExcludeFromCodeCoverage]
public class UsersValidatorTests {
    // â”€â”€ ChangePassword â”€â”€

    [Fact]
    public async Task ChangePassword_WithNullUserId_HasError() {
        var v = new ChangePasswordCommandValidator();
        TestValidationResult<ChangePasswordCommand> result = await v.TestValidateAsync(new ChangePasswordCommand(UserId: null, "old", "newpass"));
        result.ShouldHaveValidationErrorFor(c => c.UserId);
    }

    [Fact]
    public async Task ChangePassword_WithEmptyCurrentPassword_HasError() {
        var v = new ChangePasswordCommandValidator();
        TestValidationResult<ChangePasswordCommand> result = await v.TestValidateAsync(new ChangePasswordCommand(Guid.NewGuid(), "", "newpass"));
        result.ShouldHaveValidationErrorFor(c => c.CurrentPassword);
    }

    [Fact]
    public async Task ChangePassword_WithShortNewPassword_HasError() {
        var v = new ChangePasswordCommandValidator();
        TestValidationResult<ChangePasswordCommand> result = await v.TestValidateAsync(new ChangePasswordCommand(Guid.NewGuid(), "oldpass", "12345"));
        result.ShouldHaveValidationErrorFor(c => c.NewPassword);
    }

    [Fact]
    public async Task ChangePassword_WithSamePasswords_HasError() {
        var v = new ChangePasswordCommandValidator();
        TestValidationResult<ChangePasswordCommand> result = await v.TestValidateAsync(new ChangePasswordCommand(Guid.NewGuid(), "samepass", "samepass"));
        result.ShouldHaveValidationErrorFor(string.Empty).WithErrorCode("Validation.Invalid").Only();
    }

    [Fact]
    public async Task ChangePassword_WithValidData_NoErrors() {
        var v = new ChangePasswordCommandValidator();
        TestValidationResult<ChangePasswordCommand> result = await v.TestValidateAsync(new ChangePasswordCommand(Guid.NewGuid(), "oldpass", "newpass"));
        result.ShouldNotHaveAnyValidationErrors();
    }

    // â”€â”€ DeleteUser â”€â”€

    [Fact]
    public async Task DeleteUser_WithNullUserId_HasError() {
        var v = new DeleteUserCommandValidator();
        TestValidationResult<DeleteUserCommand> result = await v.TestValidateAsync(new DeleteUserCommand(UserId: null));
        result.ShouldHaveValidationErrorFor(c => c.UserId);
    }

    // â”€â”€ UpdateDesiredWaist â”€â”€

    [Fact]
    public async Task DeleteUser_WithEmptyUserId_HasError() {
        TestValidationResult<DeleteUserCommand> result = await new DeleteUserCommandValidator().TestValidateAsync(new DeleteUserCommand(Guid.Empty));
        result.ShouldHaveValidationErrorFor(c => c.UserId);
    }

    [Fact]
    public async Task DeleteUser_WithValidUserId_HasNoErrors() {
        TestValidationResult<DeleteUserCommand> result = await new DeleteUserCommandValidator().TestValidateAsync(new DeleteUserCommand(Guid.NewGuid()));
        result.ShouldNotHaveAnyValidationErrors();
    }

    [Fact]
    public async Task UpdateDesiredWaist_WithNullUserId_HasError() {
        var v = new UpdateDesiredWaistCommandValidator();
        TestValidationResult<UpdateDesiredWaistCommand> result = await v.TestValidateAsync(new UpdateDesiredWaistCommand(UserId: null, 80, ExpectedRevision: "0"));
        result.ShouldHaveValidationErrorFor(c => c.UserId);
    }

    [Fact]
    public async Task UpdateDesiredWaist_WithZeroValue_HasError() {
        var v = new UpdateDesiredWaistCommandValidator();
        TestValidationResult<UpdateDesiredWaistCommand> result = await v.TestValidateAsync(new UpdateDesiredWaistCommand(Guid.NewGuid(), 0, ExpectedRevision: "0"));
        result.ShouldHaveValidationErrorFor(c => c.DesiredWaistCm);
    }

    [Fact]
    public async Task UpdateDesiredWaist_WithNull_NoErrors() {
        var v = new UpdateDesiredWaistCommandValidator();
        TestValidationResult<UpdateDesiredWaistCommand> result = await v.TestValidateAsync(new UpdateDesiredWaistCommand(Guid.NewGuid(), DesiredWaistCm: null, ExpectedRevision: "0"));
        result.ShouldNotHaveAnyValidationErrors();
    }

    // â”€â”€ UpdateDesiredWeight â”€â”€

    [Fact]
    public async Task UpdateDesiredWeight_WithZeroValue_HasError() {
        var v = new UpdateDesiredWeightCommandValidator();
        TestValidationResult<UpdateDesiredWeightCommand> result = await v.TestValidateAsync(new UpdateDesiredWeightCommand(Guid.NewGuid(), 0, ExpectedRevision: "0"));
        result.ShouldHaveValidationErrorFor(c => c.DesiredWeightKg);
    }

    // â”€â”€ UpdateUser â”€â”€

    [Fact]
    public async Task UpdateUser_WithNullUserId_HasError() {
        var v = new UpdateUserCommandValidator();
        TestValidationResult<UpdateUserCommand> result = await v.TestValidateAsync(new UpdateUserCommand(UserId: null, Username: null, FirstName: null, LastName: null, BirthDate: null, Gender: null, WeightKg: null, HeightCm: null, ActivityLevel: null, StepGoal: null, HydrationGoal: null, Language: null, Theme: null, UiStyle: null, PushNotificationsEnabled: null, FastingPushNotificationsEnabled: null, SocialPushNotificationsEnabled: null, ProfileImage: null, ProfileImageAssetId: null, DashboardLayout: null, IsActive: null));
        result.ShouldHaveValidationErrorFor(c => c.UserId);
    }

    [Fact]
    public async Task UpdateUser_WithNegativeWeight_HasError() {
        var v = new UpdateUserCommandValidator();
        TestValidationResult<UpdateUserCommand> result = await v.TestValidateAsync(new UpdateUserCommand(Guid.NewGuid(), Username: null, FirstName: null, LastName: null, BirthDate: null, Gender: null, -1, HeightCm: null, ActivityLevel: null, StepGoal: null, HydrationGoal: null, Language: null, Theme: null, UiStyle: null, PushNotificationsEnabled: null, FastingPushNotificationsEnabled: null, SocialPushNotificationsEnabled: null, ProfileImage: null, ProfileImageAssetId: null, DashboardLayout: null, IsActive: null));
        result.ShouldHaveValidationErrorFor(c => c.WeightKg);
    }

    [Fact]
    public async Task UpdateUser_WithExcessiveWeight_HasError() {
        var validator = new UpdateUserCommandValidator();
        var command = new UpdateUserCommand(Guid.NewGuid(), Username: null, FirstName: null, LastName: null, BirthDate: null, Gender: null, WeightKg: 500.0001, HeightCm: null, ActivityLevel: null, StepGoal: null, HydrationGoal: null, Language: null, Theme: null, UiStyle: null, PushNotificationsEnabled: null, FastingPushNotificationsEnabled: null, SocialPushNotificationsEnabled: null, ProfileImage: null, ProfileImageAssetId: null, DashboardLayout: null, IsActive: null);

        TestValidationResult<UpdateUserCommand> result = await validator.TestValidateAsync(command);

        result.ShouldHaveValidationErrorFor(c => c.WeightKg);
    }

    [Fact]
    public async Task UpdateUser_WithExcessiveHeight_HasError() {
        var validator = new UpdateUserCommandValidator();
        var command = new UpdateUserCommand(Guid.NewGuid(), Username: null, FirstName: null, LastName: null, BirthDate: null, Gender: null, WeightKg: null, HeightCm: 300.0001, ActivityLevel: null, StepGoal: null, HydrationGoal: null, Language: null, Theme: null, UiStyle: null, PushNotificationsEnabled: null, FastingPushNotificationsEnabled: null, SocialPushNotificationsEnabled: null, ProfileImage: null, ProfileImageAssetId: null, DashboardLayout: null, IsActive: null);

        TestValidationResult<UpdateUserCommand> result = await validator.TestValidateAsync(command);

        result.ShouldHaveValidationErrorFor(c => c.HeightCm);
    }

    [Fact]
    public async Task SetPassword_WithNullUserId_HasError() {
        TestValidationResult<SetPasswordCommand> result = await new SetPasswordCommandValidator().TestValidateAsync(
            new SetPasswordCommand(UserId: null, "new-password"));

        result.ShouldHaveValidationErrorFor(c => c.UserId);
    }

    [Fact]
    public async Task SetPassword_WithShortPassword_HasError() {
        TestValidationResult<SetPasswordCommand> result = await new SetPasswordCommandValidator().TestValidateAsync(
            new SetPasswordCommand(Guid.NewGuid(), "12345"));

        result.ShouldHaveValidationErrorFor(c => c.NewPassword);
    }

    [Fact]
    public async Task SetPassword_WithValidCommand_HasNoErrors() {
        TestValidationResult<SetPasswordCommand> result = await new SetPasswordCommandValidator().TestValidateAsync(
            new SetPasswordCommand(Guid.NewGuid(), "new-password"));

        result.ShouldNotHaveAnyValidationErrors();
    }

    [Fact]
    public async Task UpdateUserAppearance_WithNullUserId_HasError() {
        TestValidationResult<UpdateUserAppearanceCommand> result = await new UpdateUserAppearanceCommandValidator().TestValidateAsync(
            new UpdateUserAppearanceCommand(UserId: null, "dark", UiStyle: null));

        result.ShouldHaveValidationErrorFor(c => c.UserId);
    }

    [Fact]
    public async Task UpdateUserAppearance_WithNoAppearanceFields_HasError() {
        TestValidationResult<UpdateUserAppearanceCommand> result = await new UpdateUserAppearanceCommandValidator().TestValidateAsync(
            new UpdateUserAppearanceCommand(Guid.NewGuid(), Theme: null, UiStyle: null));

        result.ShouldHaveValidationErrorFor(c => c);
    }

    [Fact]
    public async Task UpdateUserAppearance_WithThemeOnly_HasNoErrors() {
        TestValidationResult<UpdateUserAppearanceCommand> result = await new UpdateUserAppearanceCommandValidator().TestValidateAsync(
            new UpdateUserAppearanceCommand(Guid.NewGuid(), "dark", UiStyle: null));

        result.ShouldNotHaveAnyValidationErrors();
    }

    // â”€â”€ UpdateGoals â”€â”€

    [Fact]
    public async Task UpdateGoals_WithNullUserId_HasError() {
        var v = new UpdateGoalsCommandValidator();
        TestValidationResult<UpdateGoalsCommand> result = await v.TestValidateAsync(new UpdateGoalsCommand(UserId: null, DailyCalorieTarget: null, ProteinTarget: null, FatTarget: null, CarbTarget: null, FiberTarget: null, WaterGoal: null, DesiredWeightKg: null, DesiredWaistCm: null, ExpectedRevision: "0", CalorieCyclingEnabled: null, MondayCalories: null, TuesdayCalories: null, WednesdayCalories: null, ThursdayCalories: null, FridayCalories: null, SaturdayCalories: null, SundayCalories: null));
        result.ShouldHaveValidationErrorFor(c => c.UserId);
    }

    [Fact]
    public async Task UpdateGoals_WithNegativeCalorieTarget_HasError() {
        var v = new UpdateGoalsCommandValidator();
        TestValidationResult<UpdateGoalsCommand> result = await v.TestValidateAsync(new UpdateGoalsCommand(Guid.NewGuid(), -1, ProteinTarget: null, FatTarget: null, CarbTarget: null, FiberTarget: null, WaterGoal: null, DesiredWeightKg: null, DesiredWaistCm: null, ExpectedRevision: "0", CalorieCyclingEnabled: null, MondayCalories: null, TuesdayCalories: null, WednesdayCalories: null, ThursdayCalories: null, FridayCalories: null, SaturdayCalories: null, SundayCalories: null));
        result.ShouldHaveValidationErrorFor(c => c.DailyCalorieTarget);
    }

    [Fact]
    public async Task UpdateGoals_WithValidTargets_NoErrors() {
        var v = new UpdateGoalsCommandValidator();
        TestValidationResult<UpdateGoalsCommand> result = await v.TestValidateAsync(new UpdateGoalsCommand(Guid.NewGuid(), 2000, 150, 70, 250, 30, 2500, 75, 80, ExpectedRevision: "0", CalorieCyclingEnabled: null, MondayCalories: null, TuesdayCalories: null, WednesdayCalories: null, ThursdayCalories: null, FridayCalories: null, SaturdayCalories: null, SundayCalories: null));
        result.ShouldNotHaveAnyValidationErrors();
    }

    [Fact]
    public async Task UpdateGoals_WithNegativeMondayCalories_HasError() {
        var v = new UpdateGoalsCommandValidator();
        TestValidationResult<UpdateGoalsCommand> result = await v.TestValidateAsync(new UpdateGoalsCommand(Guid.NewGuid(), DailyCalorieTarget: null, ProteinTarget: null, FatTarget: null, CarbTarget: null, FiberTarget: null, WaterGoal: null, DesiredWeightKg: null, DesiredWaistCm: null, ExpectedRevision: "0", CalorieCyclingEnabled: null, -100, TuesdayCalories: null, WednesdayCalories: null, ThursdayCalories: null, FridayCalories: null, SaturdayCalories: null, SundayCalories: null));
        result.ShouldHaveValidationErrorFor(c => c.MondayCalories);
    }

    // â”€â”€ Query validators (UserId-only) â”€â”€

    [Fact]
    public async Task UpdateGoals_WithInfiniteProteinTarget_HasError() {
        var v = new UpdateGoalsCommandValidator();
        TestValidationResult<UpdateGoalsCommand> result = await v.TestValidateAsync(new UpdateGoalsCommand(
            Guid.NewGuid(),
            DailyCalorieTarget: null,
            ProteinTarget: double.PositiveInfinity,
            FatTarget: null,
            CarbTarget: null,
            FiberTarget: null,
            WaterGoal: null,
            DesiredWeightKg: null,
            DesiredWaistCm: null, ExpectedRevision: "0"));

        result.ShouldHaveValidationErrorFor(c => c.ProteinTarget);
    }

    [Fact]
    public async Task UpdateGoals_WithNaNMondayCalories_HasError() {
        var v = new UpdateGoalsCommandValidator();
        TestValidationResult<UpdateGoalsCommand> result = await v.TestValidateAsync(new UpdateGoalsCommand(
            Guid.NewGuid(),
            DailyCalorieTarget: null,
            ProteinTarget: null,
            FatTarget: null,
            CarbTarget: null,
            FiberTarget: null,
            WaterGoal: null,
            DesiredWeightKg: null,
            DesiredWaistCm: null, ExpectedRevision: "0",
            MondayCalories: double.NaN));

        result.ShouldHaveValidationErrorFor(c => c.MondayCalories);
    }

    [Fact]
    public async Task GetDesiredWaist_WithNullUserId_HasError() {
        TestValidationResult<GetDesiredWaistQuery> result = await new GetDesiredWaistQueryValidator().TestValidateAsync(new GetDesiredWaistQuery(UserId: null));
        result.ShouldHaveValidationErrorFor(c => c.UserId);
    }

    [Fact]
    public async Task GetDesiredWeight_WithNullUserId_HasError() {
        TestValidationResult<GetDesiredWeightQuery> result = await new GetDesiredWeightQueryValidator().TestValidateAsync(new GetDesiredWeightQuery(UserId: null));
        Assert.False(result.IsValid);
        result.ShouldHaveValidationErrorFor(c => c.UserId).WithErrorCode("Authentication.InvalidToken").Only();
    }

    [Fact]
    public async Task GetUserById_WithNullUserId_HasError() {
        TestValidationResult<GetUserByIdQuery> result = await new GetUserByIdQueryValidator().TestValidateAsync(new GetUserByIdQuery(UserId: null));
        result.ShouldHaveValidationErrorFor(c => c.UserId);
    }

    [Fact]
    public async Task GetUserGoals_WithNullUserId_HasError() {
        TestValidationResult<GetUserGoalsQuery> result = await new GetUserGoalsQueryValidator().TestValidateAsync(new GetUserGoalsQuery(UserId: null));
        result.ShouldHaveValidationErrorFor(c => c.UserId);
    }
}
