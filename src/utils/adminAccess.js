export const destination = user => user?.role === "Admin" ? "/admin/dashboard" : "/dashboard";

export function profileAccess(data) {
  if (data?.success !== true || !data.user?._id) return "error";
  return data.user.role === "Admin" && data.user.isVerified === true &&
    data.user.deletedAt == null ? "allowed" : "denied";
}
