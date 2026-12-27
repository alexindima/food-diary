using System.Runtime.InteropServices;

namespace FoodDiary.Modules.Exercises.Contracts.Models;

[StructLayout(LayoutKind.Auto)]
public readonly record struct ExerciseCalorieTotals(double Day, double Period);
