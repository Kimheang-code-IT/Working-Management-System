from sqlalchemy import NullPool, create_engine

from alembic import context
from app.core.config import get_settings
from app.models import Base

# A restore migrates a database that isn't live yet and passes its address here.
url = context.config.attributes.get("url") or get_settings().database_url

with create_engine(url, poolclass=NullPool).connect() as connection:
    context.configure(connection=connection, target_metadata=Base.metadata)
    with context.begin_transaction():
        context.run_migrations()
    connection.commit()
