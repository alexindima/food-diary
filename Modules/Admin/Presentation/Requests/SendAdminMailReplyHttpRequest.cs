using System.ComponentModel.DataAnnotations;
using FoodDiary.Modules.Admin.Application.Commands.SendAdminMailReply;

namespace FoodDiary.Modules.Admin.Presentation.Requests;

public sealed record SendAdminMailReplyHttpRequest(
    Guid SubmissionId,
    [Required, StringLength(SendAdminMailReplyCommand.MaximumBodyLength)] string TextBody);
