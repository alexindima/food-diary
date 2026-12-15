using System.ComponentModel.DataAnnotations;

namespace FoodDiary.Presentation.Api.Policies;

/// <summary>Reject the sentinel day at the HTTP boundary, including non-midnight calendar encodings.</summary>
[AttributeUsage(AttributeTargets.Parameter | AttributeTargets.Property)]
public sealed class RecordedDateAttribute : ValidationAttribute {
    public RecordedDateAttribute() : base("The {0} field must contain a recorded date.") {
    }

    public override bool IsValid(object? value) => value is DateTime date && date.Date > DateTime.MinValue;
}
