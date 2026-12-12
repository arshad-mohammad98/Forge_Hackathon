"""Public Pydantic schemas for institution and department dropdowns."""

from pydantic import BaseModel, ConfigDict


class InstitutionPublic(BaseModel):
    """Public institution fields exposed for registration dropdowns."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str
    code: str


class DepartmentPublic(BaseModel):
    """Public department fields scoped to an institution."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    institution_id: str
    name: str
