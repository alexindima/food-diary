using System.Runtime.InteropServices;

namespace FoodDiary.Modules.Tdee.Contracts.Models;

[StructLayout(LayoutKind.Auto)]
public readonly record struct TdeeWeightSample(DateTime Date, double WeightKg);
