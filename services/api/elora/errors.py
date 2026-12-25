class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str, details: dict | None = None):
        self.status, self.code, self.message, self.details = status, code, message, details or {}
        super().__init__(message)


def not_found(what: str = "Resource") -> ApiError:
    # Also used for "exists but you may not see it", so responses never confirm hidden objects.
    return ApiError(404, "not_found", f"{what} was not found")


def forbidden(message: str = "You don't have permission to do that") -> ApiError:
    return ApiError(403, "forbidden", message)


def invalid(message: str, code: str = "invalid_request", **details) -> ApiError:
    return ApiError(422, code, message, details)


def conflict(message: str, code: str = "conflict", **details) -> ApiError:
    return ApiError(409, code, message, details)


def unavailable(message: str, code: str = "provider_unavailable") -> ApiError:
    return ApiError(503, code, message)
