import pkg from "pg";
import { env } from "../config";

const { Pool } = pkg;

const pool = new Pool({ connectionString: env.postgresUrl });

export default pool;
